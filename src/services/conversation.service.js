import { Conversation, buildDirectKey } from "../models/conversation.model.js";
import { Message } from "../models/message.model.js";
import { User } from "../models/user.model.js";
import ApiError from "../utils/apiError.js";
import { assertValidObjectId } from "../validators/common.validator.js";
import {
    emitToConversation,
    emitToUser,
    joinUserSocketsToConversation,
} from "../utils/socket.js";

const PARTICIPANT_USER_FIELDS = "fullName email profilePic bio lastSeen createdAt";
export const LAST_MESSAGE_SELECT =
    "senderId receiverId text image attachments isEdited deletedForEveryone deletedFor isForwarded createdAt deliveredTo readBy";

export const formatConversationForUser = (conversation, currentUserId) => {
    const conv = conversation.toObject ? conversation.toObject() : conversation;
    const meId = String(currentUserId);
    const myEntry = (conv.participants || []).find(
        (p) => String(p.user?._id || p.user) === meId
    );

    const formattedParticipants = (conv.participants || []).map((p) => {
        const userObj = p.user && typeof p.user === "object" ? p.user : { _id: p.user };
        return {
            _id: userObj._id,
            fullName: userObj.fullName,
            email: userObj.email,
            profilePic: userObj.profilePic,
            bio: userObj.bio,
            lastSeen: userObj.lastSeen,
            createdAt: userObj.createdAt,
            role: p.role,
            joinedAt: p.joinedAt,
        };
    });

    const otherParticipant =
        conv.type === "direct"
            ? formattedParticipants.find((p) => String(p._id) !== meId) || null
            : null;

    let lastMessage = conv.lastMessage || null;
    if (lastMessage) {
        const deletedForMe = (lastMessage.deletedFor || []).some(
            (uid) => String(uid) === meId
        );
        if (deletedForMe) {
            lastMessage = {
                _id: lastMessage._id,
                senderId: lastMessage.senderId,
                text: "Message removed",
                deletedForMe: true,
                createdAt: lastMessage.createdAt,
            };
        } else if (lastMessage.deletedForEveryone) {
            lastMessage = {
                _id: lastMessage._id,
                senderId: lastMessage.senderId,
                text: "",
                deletedForEveryone: true,
                createdAt: lastMessage.createdAt,
            };
        }
    }

    return {
        _id: conv._id,
        type: conv.type,
        groupName: conv.groupName || null,
        groupAvatar: conv.groupAvatar || "",
        groupDescription: conv.groupDescription || "",
        participants: formattedParticipants,
        otherParticipant,
        lastMessage,
        lastMessageAt: conv.lastMessageAt,
        unreadCount: myEntry?.unreadCount || 0,
        pinned: Boolean(myEntry?.pinned),
        archived: Boolean(myEntry?.archived),
        muted: Boolean(myEntry?.muted),
        lastReadAt: myEntry?.lastReadAt || null,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
    };
};

export const populateConversationQuery = (query) =>
    query
        .populate("participants.user", PARTICIPANT_USER_FIELDS)
        .populate({
            path: "lastMessage",
            select: LAST_MESSAGE_SELECT,
        });

export const assertConversationMember = async (conversationId, userId) => {
    assertValidObjectId(conversationId, "conversation ID");

    const conversation = await Conversation.findOne({
        _id: conversationId,
        "participants.user": userId,
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found or access denied");
    }

    return conversation;
};

export const findOrCreateDirectConversation = async (currentUserId, targetUserId) => {
    assertValidObjectId(targetUserId, "user ID");

    if (String(currentUserId) === String(targetUserId)) {
        throw new ApiError(400, "Cannot start a conversation with yourself");
    }

    const targetExists = await User.exists({ _id: targetUserId });
    if (!targetExists) {
        throw new ApiError(404, "Recipient user not found");
    }

    const directKey = buildDirectKey(currentUserId, targetUserId);
    let conversation = await populateConversationQuery(
        Conversation.findOne({ directKey })
    );

    if (!conversation) {
        try {
            const created = await Conversation.create({
                type: "direct",
                directKey,
                participants: [
                    { user: currentUserId, role: "member" },
                    { user: targetUserId, role: "member" },
                ],
                createdBy: currentUserId,
                lastMessageAt: new Date(),
            });

            await Message.updateMany(
                {
                    conversationId: { $exists: false },
                    $or: [
                        { senderId: currentUserId, receiverId: targetUserId },
                        { senderId: targetUserId, receiverId: currentUserId },
                    ],
                },
                { $set: { conversationId: created._id } }
            );

            const latestLegacyMessage = await Message.findOne({
                conversationId: created._id,
            })
                .sort({ createdAt: -1 })
                .select("_id createdAt");

            if (latestLegacyMessage) {
                created.lastMessage = latestLegacyMessage._id;
                created.lastMessageAt = latestLegacyMessage.createdAt;
                await created.save();
            }

            conversation = await populateConversationQuery(
                Conversation.findById(created._id)
            );
        } catch (error) {
            if (error?.code === 11000) {
                conversation = await populateConversationQuery(
                    Conversation.findOne({ directKey })
                );
            } else {
                throw error;
            }
        }
    }

    joinUserSocketsToConversation(currentUserId, conversation._id);
    joinUserSocketsToConversation(targetUserId, conversation._id);

    return formatConversationForUser(conversation, currentUserId);
};

export const listUserConversations = async (currentUserId) => {
    const conversations = await populateConversationQuery(
        Conversation.find({ "participants.user": currentUserId })
            .sort({ lastMessageAt: -1 })
    );

    const formatted = conversations.map((conv) =>
        formatConversationForUser(conv, currentUserId)
    );

    formatted.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
    });

    return formatted;
};

export const updateParticipantPreferences = async (
    conversationId,
    userId,
    { pinned, archived, muted }
) => {
    await assertConversationMember(conversationId, userId);

    const setUpdates = {};
    if (typeof pinned === "boolean") setUpdates["participants.$.pinned"] = pinned;
    if (typeof archived === "boolean") setUpdates["participants.$.archived"] = archived;
    if (typeof muted === "boolean") setUpdates["participants.$.muted"] = muted;

    if (Object.keys(setUpdates).length === 0) {
        throw new ApiError(400, "No valid preference fields provided");
    }

    const updated = await populateConversationQuery(
        Conversation.findOneAndUpdate(
            { _id: conversationId, "participants.user": userId },
            { $set: setUpdates },
            { new: true }
        )
    );

    return formatConversationForUser(updated, userId);
};

export const markConversationAsRead = async (conversationId, userId) => {
    await assertConversationMember(conversationId, userId);

    const now = new Date();

    await Message.updateMany(
        {
            conversationId,
            senderId: { $ne: userId },
            deletedFor: { $ne: userId },
            "readBy.userId": { $ne: userId },
        },
        {
            $push: { readBy: { userId, readAt: now } },
            $addToSet: { deliveredTo: userId },
        }
    );

    const updated = await populateConversationQuery(
        Conversation.findOneAndUpdate(
            { _id: conversationId, "participants.user": userId },
            {
                $set: {
                    "participants.$.unreadCount": 0,
                    "participants.$.lastReadAt": now,
                },
            },
            { new: true }
        )
    );

    emitToConversation(conversationId, "messages:read", {
        conversationId: String(conversationId),
        userId: String(userId),
        readAt: now.toISOString(),
    });

    emitToUser(userId, "conversation:updated", formatConversationForUser(updated, userId));

    return formatConversationForUser(updated, userId);
};

export const getConversationSharedMedia = async (
    conversationId,
    userId,
    { limit = 50 } = {}
) => {
    await assertConversationMember(conversationId, userId);

    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);

    const messagesWithAssets = await Message.find({
        conversationId,
        deletedForEveryone: { $ne: true },
        deletedFor: { $ne: userId },
        $or: [
            { image: { $exists: true, $nin: [null, ""] } },
            { "attachments.0": { $exists: true } },
        ],
    })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .select("_id senderId image attachments createdAt")
        .populate("senderId", "fullName profilePic")
        .lean();

    const media = [];
    const files = [];

    for (const msg of messagesWithAssets) {
        if (msg.image) {
            media.push({
                _id: `${msg._id}-img`,
                messageId: msg._id,
                image: msg.image,
                senderId: msg.senderId,
                createdAt: msg.createdAt,
            });
        }

        for (const [idx, att] of (msg.attachments || []).entries()) {
            if (att.resourceType === "image") {
                media.push({
                    _id: `${msg._id}-att-${idx}`,
                    messageId: msg._id,
                    image: att.url,
                    name: att.name,
                    senderId: msg.senderId,
                    createdAt: msg.createdAt,
                });
            } else {
                files.push({
                    _id: `${msg._id}-file-${idx}`,
                    messageId: msg._id,
                    url: att.url,
                    name: att.name,
                    mimeType: att.mimeType,
                    size: att.size,
                    senderId: msg.senderId,
                    createdAt: msg.createdAt,
                });
            }
        }
    }

    return { media, files };
};

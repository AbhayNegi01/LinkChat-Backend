import { Conversation } from "../models/conversation.model.js";
import { Message } from "../models/message.model.js";
import ApiError from "../utils/apiError.js";
import {
    deleteCloudinaryAsset,
    uploadAttachment,
    uploadImage,
} from "../utils/cloudinary.js";
import {
    emitToConversation,
    emitToUser,
    isUserOnline,
    joinUserSocketsToConversation,
} from "../utils/socket.js";
import { assertValidObjectId } from "../validators/common.validator.js";
import {
    assertConversationMember,
    findOrCreateDirectConversation,
    formatConversationForUser,
    populateConversationQuery,
} from "./conversation.service.js";

const REPLY_POPULATE = {
    path: "replyTo",
    select: "_id senderId text image attachments deletedForEveryone createdAt",
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const serializeMessage = (msg) => {
    const obj = msg.toObject ? msg.toObject() : { ...msg };
    delete obj.imagePublicId;
    if (Array.isArray(obj.attachments)) {
        obj.attachments = obj.attachments.map((att) => {
            const cleanAtt = { ...att };
            delete cleanAtt.publicId;
            return cleanAtt;
        });
    }
    if (obj.deletedForEveryone) {
        obj.text = "";
        obj.image = null;
        obj.attachments = [];
        obj.reactions = [];
    }
    if (obj.replyTo && typeof obj.replyTo === "object" && obj.replyTo.deletedForEveryone) {
        obj.replyTo = {
            _id: obj.replyTo._id,
            senderId: obj.replyTo.senderId,
            text: "",
            image: null,
            attachments: [],
            deletedForEveryone: true,
            createdAt: obj.replyTo.createdAt,
        };
    }
    return obj;
};

const broadcastConversationUpdate = async (conversationId) => {
    const updatedConversation = await populateConversationQuery(
        Conversation.findById(conversationId)
    );
    if (!updatedConversation) return;

    for (const participant of updatedConversation.participants) {
        const participantId = participant.user?._id || participant.user;
        emitToUser(
            participantId,
            "conversation:updated",
            formatConversationForUser(updatedConversation, participantId)
        );
    }
};

export const getConversationMessages = async (
    conversationId,
    userId,
    { before, limit = 40 } = {}
) => {
    await assertConversationMember(conversationId, userId);

    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);
    const query = {
        conversationId,
        deletedFor: { $ne: userId },
    };

    if (before) {
        const beforeDate = new Date(before);
        if (Number.isNaN(beforeDate.getTime())) {
            throw new ApiError(400, "Invalid pagination cursor");
        }
        query.createdAt = { $lt: beforeDate };
    }

    const docs = await Message.find(query)
        .sort({ createdAt: -1 })
        .limit(safeLimit + 1)
        .populate(REPLY_POPULATE)
        .lean();

    const hasMore = docs.length > safeLimit;
    const pageDocs = hasMore ? docs.slice(0, safeLimit) : docs;
    pageDocs.reverse();

    const nextCursor =
        hasMore && pageDocs.length > 0 ? pageDocs[0].createdAt.toISOString() : null;

    return {
        messages: pageDocs.map(serializeMessage),
        hasMore,
        nextCursor,
    };
};

export const sendConversationMessage = async ({
    conversationId,
    senderId,
    text,
    image,
    attachments,
    replyToId,
}) => {
    const conversation = await assertConversationMember(conversationId, senderId);

    const cleanText = typeof text === "string" ? text.trim() : "";
    const incomingAttachments = Array.isArray(attachments) ? attachments : [];

    if (incomingAttachments.length > 5) {
        throw new ApiError(400, "You can attach up to 5 files per message");
    }

    if (!cleanText && !image && incomingAttachments.length === 0) {
        throw new ApiError(400, "Message must contain text or an attachment");
    }
    if (cleanText.length > 4000) {
        throw new ApiError(400, "Message text cannot exceed 4000 characters");
    }

    let validReplyTo = null;
    if (replyToId) {
        assertValidObjectId(replyToId, "reply message ID");
        const replyTarget = await Message.findOne({
            _id: replyToId,
            conversationId: conversation._id,
            deletedFor: { $ne: senderId },
        }).select("_id");
        if (!replyTarget) {
            throw new ApiError(404, "Referenced message not found in this conversation");
        }
        validReplyTo = replyTarget._id;
    }

    let imageUrl;
    let imagePublicId;
    if (image) {
        const uploaded = await uploadImage(image, {
            folder: "linkchat/messages",
            maxBytes: 8 * 1024 * 1024,
        });
        imageUrl = uploaded.url;
        imagePublicId = uploaded.publicId;
    }

    const uploadedAttachments = [];
    for (const att of incomingAttachments) {
        if (!att?.dataUrl) {
            throw new ApiError(400, "Invalid attachment payload");
        }
        const uploaded = await uploadAttachment(
            { dataUrl: att.dataUrl, name: att.name },
            { maxBytes: 8 * 1024 * 1024 }
        );
        uploadedAttachments.push(uploaded);
    }

    const otherParticipants = conversation.participants.filter(
        (p) => String(p.user) !== String(senderId)
    );

    const receiverId =
        conversation.type === "direct" && otherParticipants[0]
            ? otherParticipants[0].user
            : undefined;

    const deliveredTo = otherParticipants
        .map((p) => p.user)
        .filter((uid) => isUserOnline(uid));

    const newMessage = await Message.create({
        conversationId: conversation._id,
        senderId,
        receiverId,
        text: cleanText || undefined,
        image: imageUrl,
        imagePublicId,
        attachments: uploadedAttachments,
        replyTo: validReplyTo,
        deliveredTo,
        readBy: [],
    });

    const now = newMessage.createdAt || new Date();

    await Conversation.updateOne(
        { _id: conversation._id },
        {
            $set: {
                lastMessage: newMessage._id,
                lastMessageAt: now,
            },
        }
    );

    await Conversation.updateOne(
        { _id: conversation._id },
        {
            $inc: { "participants.$[other].unreadCount": 1 },
            $set: { "participants.$[other].archived": false },
        },
        {
            arrayFilters: [{ "other.user": { $ne: senderId } }],
        }
    );

    for (const participant of conversation.participants) {
        joinUserSocketsToConversation(participant.user, conversation._id);
    }

    const populatedMessage = await Message.findById(newMessage._id)
        .populate(REPLY_POPULATE)
        .lean();

    const serializedMessage = serializeMessage(populatedMessage);

    emitToConversation(conversation._id, "newMessage", serializedMessage);
    await broadcastConversationUpdate(conversation._id);

    return serializedMessage;
};

export const editConversationMessage = async ({ messageId, userId, text }) => {
    assertValidObjectId(messageId, "message ID");

    const cleanText = typeof text === "string" ? text.trim() : "";
    if (!cleanText) {
        throw new ApiError(400, "Message text cannot be empty");
    }
    if (cleanText.length > 4000) {
        throw new ApiError(400, "Message text cannot exceed 4000 characters");
    }

    const message = await Message.findById(messageId);
    if (!message) {
        throw new ApiError(404, "Message not found");
    }

    await assertConversationMember(message.conversationId, userId);

    if (String(message.senderId) !== String(userId)) {
        throw new ApiError(403, "You can only edit your own messages");
    }
    if (message.deletedForEveryone) {
        throw new ApiError(400, "Deleted messages cannot be edited");
    }

    message.text = cleanText;
    message.isEdited = true;
    message.editedAt = new Date();
    await message.save();

    const populated = await Message.findById(message._id)
        .populate(REPLY_POPULATE)
        .lean();

    const serialized = serializeMessage(populated);

    emitToConversation(message.conversationId, "message:updated", serialized);
    await broadcastConversationUpdate(message.conversationId);

    return serialized;
};

export const deleteConversationMessage = async ({
    messageId,
    userId,
    scope = "me",
}) => {
    assertValidObjectId(messageId, "message ID");
    if (scope !== "me" && scope !== "everyone") {
        throw new ApiError(400, "Delete scope must be 'me' or 'everyone'");
    }

    const message = await Message.findById(messageId).select(
        "+imagePublicId +attachments.publicId"
    );
    if (!message) {
        throw new ApiError(404, "Message not found");
    }

    await assertConversationMember(message.conversationId, userId);

    if (scope === "me") {
        await Message.updateOne(
            { _id: message._id },
            { $addToSet: { deletedFor: userId } }
        );

        const payload = {
            conversationId: String(message.conversationId),
            messageId: String(message._id),
            scope: "me",
        };
        emitToUser(userId, "message:deleted", payload);
        await broadcastConversationUpdate(message.conversationId);
        return payload;
    }

    if (String(message.senderId) !== String(userId)) {
        throw new ApiError(403, "You can only delete your own messages for everyone");
    }

    if (!message.deletedForEveryone) {
        if (message.imagePublicId) {
            await deleteCloudinaryAsset(message.imagePublicId, "image");
        }
        for (const att of message.attachments || []) {
            if (att.publicId) {
                await deleteCloudinaryAsset(att.publicId, att.resourceType || "raw");
            }
        }
    }

    const deletedAt = new Date();
    message.text = "";
    message.image = null;
    message.imagePublicId = undefined;
    message.attachments = [];
    message.reactions = [];
    message.deletedForEveryone = true;
    message.deletedAt = deletedAt;
    await message.save();

    const payload = {
        conversationId: String(message.conversationId),
        messageId: String(message._id),
        scope: "everyone",
        deletedAt: deletedAt.toISOString(),
    };

    emitToConversation(message.conversationId, "message:deleted", payload);
    await broadcastConversationUpdate(message.conversationId);

    return payload;
};

export const toggleMessageReaction = async ({ messageId, userId, emoji }) => {
    assertValidObjectId(messageId, "message ID");

    const cleanEmoji = typeof emoji === "string" ? emoji.trim() : "";
    if (!cleanEmoji || cleanEmoji.length > 16) {
        throw new ApiError(400, "Please provide a valid emoji reaction");
    }

    const message = await Message.findById(messageId);
    if (!message) {
        throw new ApiError(404, "Message not found");
    }

    await assertConversationMember(message.conversationId, userId);

    if (
        message.deletedForEveryone ||
        (message.deletedFor || []).some((uid) => String(uid) === String(userId))
    ) {
        throw new ApiError(400, "Cannot react to a deleted message");
    }

    const existingIndex = (message.reactions || []).findIndex(
        (r) => String(r.userId) === String(userId) && r.emoji === cleanEmoji
    );

    if (existingIndex >= 0) {
        message.reactions.splice(existingIndex, 1);
    } else {
        message.reactions.push({ emoji: cleanEmoji, userId });
    }

    await message.save();

    const payload = {
        conversationId: String(message.conversationId),
        messageId: String(message._id),
        reactions: message.reactions,
    };

    emitToConversation(message.conversationId, "message:reaction", payload);
    return payload;
};

export const forwardConversationMessage = async ({
    messageId,
    userId,
    targetConversationIds = [],
    targetUserIds = [],
}) => {
    assertValidObjectId(messageId, "message ID");

    const source = await Message.findById(messageId).lean();
    if (!source) {
        throw new ApiError(404, "Message not found");
    }

    await assertConversationMember(source.conversationId, userId);

    if (
        source.deletedForEveryone ||
        (source.deletedFor || []).some((uid) => String(uid) === String(userId))
    ) {
        throw new ApiError(400, "Deleted messages cannot be forwarded");
    }

    const convIdSet = new Set(
        (Array.isArray(targetConversationIds) ? targetConversationIds : []).map(String)
    );

    const targetUsers = Array.isArray(targetUserIds) ? targetUserIds : [];
    for (const targetUserId of targetUsers) {
        const conv = await findOrCreateDirectConversation(userId, targetUserId);
        convIdSet.add(String(conv._id));
    }

    const finalTargetIds = Array.from(convIdSet);
    if (finalTargetIds.length === 0) {
        throw new ApiError(400, "Select at least one recipient to forward to");
    }
    if (finalTargetIds.length > 10) {
        throw new ApiError(400, "You can forward to at most 10 chats at once");
    }

    const forwardedMessages = [];

    for (const targetConvId of finalTargetIds) {
        const conversation = await assertConversationMember(targetConvId, userId);

        const otherParticipants = conversation.participants.filter(
            (p) => String(p.user) !== String(userId)
        );
        const receiverId =
            conversation.type === "direct" && otherParticipants[0]
                ? otherParticipants[0].user
                : undefined;

        const deliveredTo = otherParticipants
            .map((p) => p.user)
            .filter((uid) => isUserOnline(uid));

        // Reuse existing URLs without copying publicId so deleting a forward doesn't erase source media
        const clonedAttachments = (source.attachments || []).map((att) => ({
            url: att.url,
            name: att.name,
            mimeType: att.mimeType,
            size: att.size,
            resourceType: att.resourceType || "raw",
        }));

        const forwarded = await Message.create({
            conversationId: conversation._id,
            senderId: userId,
            receiverId,
            text: source.text || undefined,
            image: source.image || undefined,
            attachments: clonedAttachments,
            forwardedFrom: source._id,
            isForwarded: true,
            deliveredTo,
            readBy: [],
        });

        await Conversation.updateOne(
            { _id: conversation._id },
            {
                $set: {
                    lastMessage: forwarded._id,
                    lastMessageAt: forwarded.createdAt,
                },
            }
        );

        await Conversation.updateOne(
            { _id: conversation._id },
            {
                $inc: { "participants.$[other].unreadCount": 1 },
                $set: { "participants.$[other].archived": false },
            },
            {
                arrayFilters: [{ "other.user": { $ne: userId } }],
            }
        );

        for (const participant of conversation.participants) {
            joinUserSocketsToConversation(participant.user, conversation._id);
        }

        const serialized = serializeMessage(forwarded);
        emitToConversation(conversation._id, "newMessage", serialized);
        await broadcastConversationUpdate(conversation._id);
        forwardedMessages.push(serialized);
    }

    return forwardedMessages;
};

export const searchConversationMessages = async (
    conversationId,
    userId,
    { q, limit = 40 } = {}
) => {
    await assertConversationMember(conversationId, userId);

    const queryText = typeof q === "string" ? q.trim() : "";
    if (!queryText) {
        throw new ApiError(400, "Search query is required");
    }
    if (queryText.length > 100) {
        throw new ApiError(400, "Search query cannot exceed 100 characters");
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 50);
    const regex = new RegExp(escapeRegex(queryText), "i");

    const results = await Message.find({
        conversationId,
        deletedForEveryone: { $ne: true },
        deletedFor: { $ne: userId },
        $or: [{ text: regex }, { "attachments.name": regex }],
    })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .populate(REPLY_POPULATE)
        .lean();

    return results.map(serializeMessage);
};

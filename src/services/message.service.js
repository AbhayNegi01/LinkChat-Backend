import { Conversation } from "../models/conversation.model.js";
import { Message } from "../models/message.model.js";
import ApiError from "../utils/apiError.js";
import { uploadImage } from "../utils/cloudinary.js";
import {
    emitToConversation,
    emitToUser,
    isUserOnline,
    joinUserSocketsToConversation,
} from "../utils/socket.js";
import {
    assertConversationMember,
    formatConversationForUser,
} from "./conversation.service.js";

export const getConversationMessages = async (
    conversationId,
    userId,
    { before, limit = 40 } = {}
) => {
    await assertConversationMember(conversationId, userId);

    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);
    const query = { conversationId };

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
        .lean();

    const hasMore = docs.length > safeLimit;
    const pageDocs = hasMore ? docs.slice(0, safeLimit) : docs;
    pageDocs.reverse();

    const nextCursor = hasMore && pageDocs.length > 0
        ? pageDocs[0].createdAt.toISOString()
        : null;

    return {
        messages: pageDocs,
        hasMore,
        nextCursor,
    };
};

export const sendConversationMessage = async ({
    conversationId,
    senderId,
    text,
    image,
}) => {
    const conversation = await assertConversationMember(conversationId, senderId);

    const cleanText = typeof text === "string" ? text.trim() : "";
    if (!cleanText && !image) {
        throw new ApiError(400, "Message must contain text or an image");
    }
    if (cleanText.length > 4000) {
        throw new ApiError(400, "Message text cannot exceed 4000 characters");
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

    // Increment unread count for all other participants and unarchive active threads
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

    const updatedConversation = await Conversation.findById(conversation._id)
        .populate("participants.user", "fullName email profilePic bio lastSeen createdAt")
        .populate({
            path: "lastMessage",
            select: "senderId receiverId text image createdAt deliveredTo readBy",
        });

    for (const participant of conversation.participants) {
        joinUserSocketsToConversation(participant.user, conversation._id);
    }

    const serializedMessage = newMessage.toObject();
    delete serializedMessage.imagePublicId;

    emitToConversation(conversation._id, "newMessage", serializedMessage);

    for (const participant of updatedConversation.participants) {
        const participantId = participant.user?._id || participant.user;
        emitToUser(
            participantId,
            "conversation:updated",
            formatConversationForUser(updatedConversation, participantId)
        );
    }

    return serializedMessage;
};

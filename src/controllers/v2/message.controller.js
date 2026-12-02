import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/apiResponse.js";
import {
    deleteConversationMessage,
    editConversationMessage,
    forwardConversationMessage,
    getConversationMessages,
    searchConversationMessages,
    sendConversationMessage,
    toggleMessageReaction,
} from "../../services/message.service.js";

export const getMessagesV2 = asyncHandler(async (req, res) => {
    const { conversationId } = req.params;
    const { before, limit } = req.query || {};

    const result = await getConversationMessages(conversationId, req.user._id, {
        before,
        limit,
    });

    return res
        .status(200)
        .json(new ApiResponse(200, result, "Messages fetched successfully."));
});

export const sendMessageV2 = asyncHandler(async (req, res) => {
    const { conversationId } = req.params;
    const { text, image, attachments, replyTo } = req.body || {};

    const message = await sendConversationMessage({
        conversationId,
        senderId: req.user._id,
        text,
        image,
        attachments,
        replyToId: replyTo,
    });

    return res
        .status(201)
        .json(new ApiResponse(201, { message }, "Message sent successfully."));
});

export const editMessageV2 = asyncHandler(async (req, res) => {
    const { messageId } = req.params;
    const { text } = req.body || {};

    const message = await editConversationMessage({
        messageId,
        userId: req.user._id,
        text,
    });

    return res
        .status(200)
        .json(new ApiResponse(200, { message }, "Message updated."));
});

export const deleteMessageV2 = asyncHandler(async (req, res) => {
    const { messageId } = req.params;
    const scope = req.query?.scope || req.body?.scope || "me";

    const result = await deleteConversationMessage({
        messageId,
        userId: req.user._id,
        scope,
    });

    return res
        .status(200)
        .json(new ApiResponse(200, result, "Message deleted."));
});

export const toggleReactionV2 = asyncHandler(async (req, res) => {
    const { messageId } = req.params;
    const { emoji } = req.body || {};

    const result = await toggleMessageReaction({
        messageId,
        userId: req.user._id,
        emoji,
    });

    return res
        .status(200)
        .json(new ApiResponse(200, result, "Reaction updated."));
});

export const forwardMessageV2 = asyncHandler(async (req, res) => {
    const { messageId } = req.params;
    const { targetConversationIds, targetUserIds } = req.body || {};

    const forwardedMessages = await forwardConversationMessage({
        messageId,
        userId: req.user._id,
        targetConversationIds,
        targetUserIds,
    });

    return res
        .status(201)
        .json(new ApiResponse(201, { forwardedMessages }, "Message forwarded."));
});

export const searchMessagesV2 = asyncHandler(async (req, res) => {
    const { conversationId } = req.params;
    const { q, limit } = req.query || {};

    const messages = await searchConversationMessages(conversationId, req.user._id, {
        q,
        limit,
    });

    return res
        .status(200)
        .json(new ApiResponse(200, { messages }, "Messages searched."));
});

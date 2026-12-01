import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/apiResponse.js";
import {
    getConversationMessages,
    sendConversationMessage,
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
    const { text, image } = req.body || {};

    const message = await sendConversationMessage({
        conversationId,
        senderId: req.user._id,
        text,
        image,
    });

    return res
        .status(201)
        .json(new ApiResponse(201, { message }, "Message sent successfully."));
});

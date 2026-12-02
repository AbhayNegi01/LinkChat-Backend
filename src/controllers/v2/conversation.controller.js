import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/apiResponse.js";
import {
    findOrCreateDirectConversation,
    getConversationSharedMedia,
    listUserConversations,
    markConversationAsRead,
    updateParticipantPreferences,
} from "../../services/conversation.service.js";

export const getConversationsV2 = asyncHandler(async (req, res) => {
    const conversations = await listUserConversations(req.user._id);

    return res
        .status(200)
        .json(new ApiResponse(200, { conversations }, "Conversations fetched."));
});

export const resolveDirectConversationV2 = asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const conversation = await findOrCreateDirectConversation(req.user._id, userId);

    return res
        .status(200)
        .json(new ApiResponse(200, { conversation }, "Conversation ready."));
});

export const updateConversationPreferencesV2 = asyncHandler(async (req, res) => {
    const { conversationId } = req.params;
    const { pinned, archived, muted } = req.body || {};

    const conversation = await updateParticipantPreferences(
        conversationId,
        req.user._id,
        { pinned, archived, muted }
    );

    return res
        .status(200)
        .json(new ApiResponse(200, { conversation }, "Preferences updated."));
});

export const markConversationReadV2 = asyncHandler(async (req, res) => {
    const { conversationId } = req.params;
    const conversation = await markConversationAsRead(conversationId, req.user._id);

    return res
        .status(200)
        .json(new ApiResponse(200, { conversation }, "Conversation marked as read."));
});

export const getSharedMediaV2 = asyncHandler(async (req, res) => {
    const { conversationId } = req.params;
    const { limit } = req.query || {};
    const { media, files } = await getConversationSharedMedia(
        conversationId,
        req.user._id,
        { limit }
    );

    return res
        .status(200)
        .json(new ApiResponse(200, { media, files }, "Shared media fetched."));
});

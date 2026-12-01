import { Message } from "../models/message.model.js";
import { User } from "../models/user.model.js";
import ApiError from "../utils/apiError.js";
import ApiResponse from "../utils/apiResponse.js";
import asyncHandler from "../utils/asyncHandler.js";
import { uploadImage } from "../utils/cloudinary.js";
import { emitToUser } from "../utils/socket.js";
import { assertValidObjectId } from "../validators/common.validator.js";

const getUsers = asyncHandler(async (req, res) => {
    const loggedInUserId = req.user._id;

    const filteredUsers = await User.find({
        _id: { $ne: loggedInUserId },
    }).select("-password -refreshToken -profilePicPublicId");

    return res
        .status(200)
        .json(new ApiResponse(200, filteredUsers, "All the users are fetched."));
});

const getMessages = asyncHandler(async (req, res) => {
    const { id: userToChatId } = req.params;
    assertValidObjectId(userToChatId, "user ID");

    const myId = req.user._id;

    const messages = await Message.find({
        $or: [
            { senderId: myId, receiverId: userToChatId },
            { senderId: userToChatId, receiverId: myId },
        ],
    }).sort({ createdAt: 1 });

    return res
        .status(200)
        .json(new ApiResponse(200, messages, "Messages fetched successfully."));
});

const sendMessage = asyncHandler(async (req, res) => {
    const { text, image } = req.body || {};
    const { id: receiverId } = req.params;
    assertValidObjectId(receiverId, "receiver ID");

    const senderId = req.user._id;
    const cleanText = typeof text === "string" ? text.trim() : "";

    if (!cleanText && !image) {
        throw new ApiError(400, "Message must contain text or an image.");
    }

    const receiverExists = await User.exists({ _id: receiverId });
    if (!receiverExists) {
        throw new ApiError(404, "Recipient user not found.");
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

    const newMessage = await Message.create({
        senderId,
        receiverId,
        text: cleanText || undefined,
        image: imageUrl,
        imagePublicId,
    });

    const serialized = newMessage.toObject();
    delete serialized.imagePublicId;

    emitToUser(receiverId, "newMessage", serialized);

    return res
        .status(201)
        .json(new ApiResponse(201, serialized, "message is created"));
});

export {
    getUsers,
    getMessages,
    sendMessage,
};

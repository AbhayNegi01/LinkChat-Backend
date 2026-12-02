import mongoose, { Schema } from "mongoose";

const readReceiptSchema = new Schema(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        readAt: {
            type: Date,
            default: Date.now,
        },
    },
    { _id: false }
);

const attachmentSchema = new Schema(
    {
        url: {
            type: String,
            required: true,
        },
        publicId: {
            type: String,
            select: false,
        },
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },
        mimeType: {
            type: String,
            required: true,
        },
        size: {
            type: Number,
            required: true,
            min: 0,
        },
        resourceType: {
            type: String,
            enum: ["image", "raw"],
            default: "raw",
        },
    },
    { _id: false }
);

const reactionSchema = new Schema(
    {
        emoji: {
            type: String,
            required: true,
            trim: true,
            maxlength: 16,
        },
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
    },
    { _id: false }
);

const messageSchema = new Schema(
    {
        conversationId: {
            type: Schema.Types.ObjectId,
            ref: "Conversation",
            index: true,
        },
        senderId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        receiverId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            index: true,
        },
        text: {
            type: String,
            trim: true,
            maxlength: [4000, "Message text cannot exceed 4000 characters"],
        },
        image: {
            type: String,
        },
        imagePublicId: {
            type: String,
            select: false,
        },
        attachments: {
            type: [attachmentSchema],
            default: [],
        },
        replyTo: {
            type: Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },
        forwardedFrom: {
            type: Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },
        isForwarded: {
            type: Boolean,
            default: false,
        },
        reactions: {
            type: [reactionSchema],
            default: [],
        },
        isEdited: {
            type: Boolean,
            default: false,
        },
        editedAt: {
            type: Date,
            default: null,
        },
        deletedFor: [
            {
                type: Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        deletedForEveryone: {
            type: Boolean,
            default: false,
        },
        deletedAt: {
            type: Date,
            default: null,
        },
        deliveredTo: [
            {
                type: Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        readBy: [readReceiptSchema],
    },
    { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: 1 });

export const Message = mongoose.model("Message", messageSchema);

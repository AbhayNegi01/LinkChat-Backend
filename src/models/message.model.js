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

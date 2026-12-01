import mongoose, { Schema } from "mongoose";

const participantSchema = new Schema(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        role: {
            type: String,
            enum: ["admin", "member"],
            default: "member",
        },
        joinedAt: {
            type: Date,
            default: Date.now,
        },
        lastReadAt: {
            type: Date,
            default: Date.now,
        },
        unreadCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        pinned: {
            type: Boolean,
            default: false,
        },
        archived: {
            type: Boolean,
            default: false,
        },
        muted: {
            type: Boolean,
            default: false,
        },
    },
    { _id: false }
);

const conversationSchema = new Schema(
    {
        type: {
            type: String,
            enum: ["direct", "group"],
            default: "direct",
            required: true,
        },
        directKey: {
            type: String,
            trim: true,
        },
        participants: {
            type: [participantSchema],
            validate: {
                validator: (list) => Array.isArray(list) && list.length >= 2,
                message: "A conversation must have at least 2 participants",
            },
        },
        groupName: {
            type: String,
            trim: true,
            maxlength: 80,
        },
        groupAvatar: {
            type: String,
            default: "",
        },
        groupAvatarPublicId: {
            type: String,
            default: "",
            select: false,
        },
        groupDescription: {
            type: String,
            trim: true,
            maxlength: 250,
            default: "",
        },
        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
        lastMessage: {
            type: Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },
        lastMessageAt: {
            type: Date,
            default: Date.now,
        },
    },
    { timestamps: true }
);

conversationSchema.index({ directKey: 1 }, { unique: true, sparse: true });
conversationSchema.index({ "participants.user": 1, lastMessageAt: -1 });

export const buildDirectKey = (userIdA, userIdB) => {
    return [String(userIdA), String(userIdB)].sort().join(":");
};

export const Conversation = mongoose.model("Conversation", conversationSchema);

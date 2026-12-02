import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { config } from "../config.js";
import { User } from "../models/user.model.js";
import { Conversation } from "../models/conversation.model.js";
import { Message } from "../models/message.model.js";

let io = null;
const userSockets = new Map(); // userId (string) -> Set<socketId>

const parseCookieHeader = (cookieHeader) => {
    const cookies = {};
    if (!cookieHeader || typeof cookieHeader !== "string") {
        return cookies;
    }

    for (const part of cookieHeader.split(";")) {
        const idx = part.indexOf("=");
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        const rawVal = part.slice(idx + 1).trim();
        if (!key) continue;
        try {
            cookies[key] = decodeURIComponent(rawVal);
        } catch {
            cookies[key] = rawVal;
        }
    }

    return cookies;
};

export const getOnlineUserIds = () => Array.from(userSockets.keys());

export const isUserOnline = (userId) => userSockets.has(String(userId));

export const getReceiverSocketIds = (userId) => {
    const sockets = userSockets.get(String(userId));
    return sockets ? Array.from(sockets) : [];
};

export const getReceiverSocketId = (userId) => {
    const ids = getReceiverSocketIds(userId);
    return ids[0];
};

export const emitToUser = (userId, event, payload) => {
    if (!io || !userId) return;
    io.to(`user:${String(userId)}`).emit(event, payload);
};

export const emitToConversation = (conversationId, event, payload) => {
    if (!io || !conversationId) return;
    io.to(`conversation:${String(conversationId)}`).emit(event, payload);
};

export const joinUserSocketsToConversation = (userId, conversationId) => {
    if (!io || !userId || !conversationId) return;
    io.in(`user:${String(userId)}`).socketsJoin(`conversation:${String(conversationId)}`);
};

export const getIO = () => io;

export const markPendingMessagesDelivered = async (userId, conversationIds) => {
    if (!userId || !Array.isArray(conversationIds) || conversationIds.length === 0) {
        return [];
    }

    const pendingFilter = {
        conversationId: { $in: conversationIds },
        senderId: { $ne: userId },
        deliveredTo: { $ne: userId },
        deletedForEveryone: { $ne: true },
    };

    const affectedConvIds = await Message.distinct("conversationId", pendingFilter);
    if (!Array.isArray(affectedConvIds) || affectedConvIds.length === 0) {
        return [];
    }

    await Message.updateMany(
        {
            ...pendingFilter,
            conversationId: { $in: affectedConvIds },
        },
        {
            $addToSet: { deliveredTo: userId },
        }
    );

    for (const convId of affectedConvIds) {
        emitToConversation(convId, "messages:delivered", {
            conversationId: String(convId),
            userId: String(userId),
        });
    }

    return affectedConvIds.map(String);
};

export const initSocket = (server) => {
    io = new Server(server, {
        cors: {
            origin: config.corsOrigins,
            credentials: true,
        },
        pingTimeout: 60000,
    });

    io.use(async (socket, next) => {
        try {
            const cookies = parseCookieHeader(socket.handshake.headers?.cookie);
            const token =
                cookies.accessToken ||
                socket.handshake.auth?.token ||
                socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, "");

            if (!token) {
                return next(new Error("Unauthorized: missing access token"));
            }

            const decoded = jwt.verify(token, config.accessTokenSecret);
            const user = await User.findById(decoded?._id)
                .select("-password -refreshToken")
                .lean();

            if (!user) {
                return next(new Error("Unauthorized: user not found"));
            }

            socket.user = user;
            socket.userId = String(user._id);
            return next();
        } catch {
            return next(new Error("Unauthorized: invalid or expired token"));
        }
    });

    io.on("connection", async (socket) => {
        const userId = socket.userId;

        if (!userSockets.has(userId)) {
            userSockets.set(userId, new Set());
        }
        userSockets.get(userId).add(socket.id);

        socket.join(`user:${userId}`);

        try {
            const conversations = await Conversation.find({
                "participants.user": userId,
            })
                .select("_id")
                .lean();

            const convIds = conversations.map((c) => c._id);
            for (const convId of convIds) {
                socket.join(`conversation:${String(convId)}`);
            }

            await markPendingMessagesDelivered(userId, convIds);
        } catch (error) {
            console.warn("Socket room sync failed:", error?.message || error);
        }

        io.emit("getOnlineUsers", getOnlineUserIds());

        socket.on("conversation:join", async ({ conversationId } = {}) => {
            if (!conversationId || !mongoose.Types.ObjectId.isValid(conversationId)) {
                return;
            }
            const isMember = await Conversation.exists({
                _id: conversationId,
                "participants.user": userId,
            });
            if (isMember) {
                socket.join(`conversation:${String(conversationId)}`);
            }
        });

        const handleTyping = async (eventName, { conversationId } = {}) => {
            if (!conversationId || !mongoose.Types.ObjectId.isValid(conversationId)) {
                return;
            }
            const roomName = `conversation:${String(conversationId)}`;
            if (!socket.rooms.has(roomName)) {
                const isMember = await Conversation.exists({
                    _id: conversationId,
                    "participants.user": userId,
                });
                if (!isMember) return;
                socket.join(roomName);
            }

            socket.to(roomName).emit(eventName, {
                conversationId: String(conversationId),
                userId,
                fullName: socket.user.fullName,
            });
        };

        socket.on("typing:start", (payload) => handleTyping("typing:start", payload));
        socket.on("typing:stop", (payload) => handleTyping("typing:stop", payload));

        socket.on("disconnect", async () => {
            const sockets = userSockets.get(userId);
            if (sockets) {
                sockets.delete(socket.id);
                if (sockets.size === 0) {
                    userSockets.delete(userId);
                    const lastSeen = new Date();
                    try {
                        await User.findByIdAndUpdate(userId, { lastSeen });
                    } catch (error) {
                        console.warn("Failed updating lastSeen:", error?.message || error);
                    }
                    io.emit("user:offline", { userId, lastSeen: lastSeen.toISOString() });
                }
            }

            io.emit("getOnlineUsers", getOnlineUserIds());
        });
    });

    return io;
};

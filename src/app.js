import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { config } from "./config.js";
import { sanitizeRequest } from "./middlewares/sanitize.middleware.js";
import errorHandler from "./middlewares/error.middleware.js";
import ApiError from "./utils/apiError.js";

// v1 routes (preserved for backward compatibility)
import userRouterV1 from "./routes/user.route.js";
import messageRouterV1 from "./routes/message.route.js";

// v2 routes
import authRouterV2 from "./routes/v2/auth.route.js";
import userRouterV2 from "./routes/v2/user.route.js";
import conversationRouterV2 from "./routes/v2/conversation.route.js";
import messageRouterV2 from "./routes/v2/message.route.js";

export const createApp = () => {
    const app = express();

    app.disable("x-powered-by");

    app.use((_req, res, next) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        next();
    });

    app.use(
        cors({
            origin: (origin, callback) => {
                if (!origin || config.corsOrigins.includes(origin)) {
                    return callback(null, true);
                }
                return callback(new ApiError(403, "Origin not allowed by CORS"));
            },
            credentials: true,
        })
    );

    app.use(express.json({ limit: "10mb" }));
    app.use(cookieParser());
    app.use(sanitizeRequest);

    app.get("/api/health", (_req, res) => {
        res.status(200).json({
            success: true,
            statusCode: 200,
            message: "LinkChat API is healthy",
            data: { uptime: process.uptime(), env: config.nodeEnv },
        });
    });

    // v1 API
    app.use("/api/v1/user", userRouterV1);
    app.use("/api/v1/message", messageRouterV1);

    // v2 API
    app.use("/api/v2/auth", authRouterV2);
    app.use("/api/v2/users", userRouterV2);
    app.use("/api/v2/conversations", conversationRouterV2);
    app.use("/api/v2/messages", messageRouterV2);

    app.use((_req, _res, next) => {
        next(new ApiError(404, "Route not found"));
    });

    app.use(errorHandler);

    return app;
};

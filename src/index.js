import http from "http";
import mongoose from "mongoose";
import { config, validateEnv } from "./config.js";
import connectDB from "./db/index.js";
import { createApp } from "./app.js";
import { initSocket } from "./utils/socket.js";

validateEnv();

const app = createApp();
const server = http.createServer(app);
initSocket(server);

const startServer = async () => {
    try {
        await connectDB();
        server.listen(config.port, () => {
            console.log(`Server is running at PORT: ${config.port}`);
        });
    } catch (error) {
        console.error("MongoDB connection failed:", error);
        process.exit(1);
    }
};

const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down gracefully...`);
    server.close(async () => {
        try {
            await mongoose.connection.close();
        } finally {
            process.exit(0);
        }
    });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startServer();

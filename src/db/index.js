import mongoose from "mongoose";
import { config } from "../config.js";

const connectDB = async () => {
    try {
        const connectionInstance = await mongoose.connect(config.mongodbUri);
        console.log(`MongoDB connected: ${connectionInstance.connection.host}`);
        return connectionInstance;
    } catch (error) {
        console.error("MongoDB connection FAILED:", error);
        process.exit(1);
    }
};

export default connectDB;

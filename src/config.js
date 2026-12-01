import dotenv from "dotenv";

dotenv.config({ path: "./.env" });

const parseCorsOrigins = (rawOrigin) => {
    if (!rawOrigin) {
        return process.env.NODE_ENV === "production"
            ? []
            : ["http://localhost:5173", "http://127.0.0.1:5173"];
    }

    return rawOrigin
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);
};

export const config = {
    port: Number(process.env.PORT) || 8000,
    nodeEnv: process.env.NODE_ENV || "development",
    isProduction: process.env.NODE_ENV === "production",
    mongodbUri: process.env.MONGODB_URI,
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN),
    accessTokenSecret: process.env.ACCESS_TOKEN_SECRET,
    accessTokenExpiry: process.env.ACCESS_TOKEN_EXPIRY || "15m",
    refreshTokenSecret: process.env.REFRESH_TOKEN_SECRET,
    refreshTokenExpiry: process.env.REFRESH_TOKEN_EXPIRY || "7d",
    cloudinary: {
        cloudName: process.env.CLOUDINARY_CLOUD_NAME,
        apiKey: process.env.CLOUDINARY_API_KEY,
        apiSecret: process.env.CLOUDINARY_API_SECRET,
    },
};

export const validateEnv = () => {
    const requiredVars = [
        "MONGODB_URI",
        "ACCESS_TOKEN_SECRET",
        "REFRESH_TOKEN_SECRET",
    ];

    const missing = requiredVars.filter((key) => !process.env[key]);
    if (missing.length > 0) {
        throw new Error(
            `Missing required environment variables: ${missing.join(", ")}`
        );
    }

    const cloudinaryMissing = [
        "CLOUDINARY_CLOUD_NAME",
        "CLOUDINARY_API_KEY",
        "CLOUDINARY_API_SECRET",
    ].filter((key) => !process.env[key]);

    if (cloudinaryMissing.length > 0 && config.nodeEnv !== "test") {
        console.warn(
            `Warning: Cloudinary env vars not configured (${cloudinaryMissing.join(", ")}). Image uploads will fail.`
        );
    }
};

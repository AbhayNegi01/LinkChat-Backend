import ApiError from "../utils/apiError.js";
import { config } from "../config.js";

const errorHandler = (err, _req, res, _next) => {
    let normalizedError = err;

    if (!(normalizedError instanceof ApiError)) {
        if (err?.name === "CastError") {
            normalizedError = new ApiError(400, `Invalid ${err.path || "identifier"} format`);
        } else if (err?.name === "ValidationError") {
            const details = Object.values(err.errors || {}).map((item) => item.message);
            normalizedError = new ApiError(400, details[0] || "Validation failed", details);
        } else if (err?.code === 11000) {
            const field = Object.keys(err.keyPattern || {})[0] || "field";
            normalizedError = new ApiError(409, `${field} already exists`);
        } else if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
            normalizedError = new ApiError(401, "Invalid or expired authentication token");
        } else if (err?.type === "entity.parse.failed") {
            normalizedError = new ApiError(400, "Malformed JSON payload");
        } else if (err?.type === "entity.too.large") {
            normalizedError = new ApiError(413, "Request payload is too large");
        } else {
            const statusCode = err?.statusCode || 500;
            const message = statusCode >= 500 && config.isProduction
                ? "Internal Server Error"
                : err?.message || "Internal Server Error";
            normalizedError = new ApiError(statusCode, message);
        }
    }

    const payload = {
        success: false,
        statusCode: normalizedError.statusCode,
        message: normalizedError.message,
        errors: normalizedError.errors || [],
        data: null,
    };

    if (!config.isProduction) {
        payload.stack = normalizedError.stack || err?.stack;
    }

    return res.status(normalizedError.statusCode).json(payload);
};

export default errorHandler;

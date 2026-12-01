import mongoose from "mongoose";
import ApiError from "../utils/apiError.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const assertValidObjectId = (id, label = "identifier") => {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, `Invalid ${label}`);
    }
};

export const assertEmail = (email) => {
    if (typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
        throw new ApiError(400, "Please provide a valid email address");
    }
    return email.trim().toLowerCase();
};

export const assertRequiredString = (value, label, { min = 1, max = 500 } = {}) => {
    if (typeof value !== "string" || !value.trim()) {
        throw new ApiError(400, `${label} is required`);
    }
    const trimmed = value.trim();
    if (trimmed.length < min) {
        throw new ApiError(400, `${label} must be at least ${min} characters`);
    }
    if (trimmed.length > max) {
        throw new ApiError(400, `${label} cannot exceed ${max} characters`);
    }
    return trimmed;
};

import { v2 as cloudinary } from "cloudinary";
import { config } from "../config.js";
import ApiError from "./apiError.js";

cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
});

const ALLOWED_IMAGE_MIME_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;

export const validateBase64Image = (dataUrl, { maxBytes = 5 * 1024 * 1024 } = {}) => {
    if (typeof dataUrl !== "string" || !dataUrl.trim()) {
        throw new ApiError(400, "Invalid image data");
    }

    const match = ALLOWED_IMAGE_MIME_RE.exec(dataUrl.trim());
    if (!match) {
        throw new ApiError(400, "Only JPEG, PNG, WebP, and GIF images are supported");
    }

    const base64Payload = match[2].replace(/\s+/g, "");
    const byteLength = Buffer.from(base64Payload, "base64").length;

    if (byteLength === 0) {
        throw new ApiError(400, "Image file is empty");
    }

    if (byteLength > maxBytes) {
        const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
        throw new ApiError(400, `Image exceeds maximum size of ${maxMb}MB`);
    }

    return {
        mimeType: match[1].toLowerCase(),
        byteLength,
    };
};

export const uploadImage = async (
    dataUrl,
    { folder = "linkchat/messages", maxBytes = 5 * 1024 * 1024 } = {}
) => {
    validateBase64Image(dataUrl, { maxBytes });

    const uploadResponse = await cloudinary.uploader.upload(dataUrl, {
        resource_type: "image",
        folder,
        transformation: [{ quality: "auto", fetch_format: "auto" }],
    });

    if (!uploadResponse?.secure_url) {
        throw new ApiError(500, "Failed to upload image");
    }

    return {
        url: uploadResponse.secure_url,
        publicId: uploadResponse.public_id,
    };
};

export const deleteImage = async (publicId) => {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
    } catch (error) {
        console.warn("Cloudinary cleanup warning:", error?.message || error);
    }
};

export default cloudinary;

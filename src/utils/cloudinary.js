import { v2 as cloudinary } from "cloudinary";
import path from "path";
import { config } from "../config.js";
import ApiError from "./apiError.js";

cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
});

const ALLOWED_IMAGE_MIME_RE =
    /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;

const DATA_URL_RE =
    /^data:([a-zA-Z0-9.+/-]+)(?:;[^,;]+)*;base64,([A-Za-z0-9+/=\s]+)$/i;

export const ALLOWED_IMAGE_MIMES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
]);

export const ALLOWED_DOCUMENT_MIMES = new Set([
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/zip",
    "application/x-zip-compressed",
]);

const sanitizeFileName = (rawName = "attachment") => {
    const base = path.basename(String(rawName || "attachment")).trim();
    const cleaned = base.replace(/[^\w.\-()\s]/g, "_").slice(0, 150);
    return cleaned || "attachment";
};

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

export const validateBase64Attachment = (
    dataUrl,
    { fileName = "attachment", maxBytes = 8 * 1024 * 1024 } = {}
) => {
    if (typeof dataUrl !== "string" || !dataUrl.trim()) {
        throw new ApiError(400, "Invalid attachment data");
    }

    const match = DATA_URL_RE.exec(dataUrl.trim());
    if (!match) {
        throw new ApiError(400, "Invalid file encoding");
    }

    const mimeType = match[1].toLowerCase();
    const isImage = ALLOWED_IMAGE_MIMES.has(mimeType);
    const isDocument = ALLOWED_DOCUMENT_MIMES.has(mimeType);

    if (!isImage && !isDocument) {
        throw new ApiError(
            400,
            "Unsupported file type. Allowed: images, PDF, Word, Excel, CSV, TXT, and ZIP."
        );
    }

    const base64Payload = match[2].replace(/\s+/g, "");
    const byteLength = Buffer.from(base64Payload, "base64").length;

    if (byteLength === 0) {
        throw new ApiError(400, "Attachment file is empty");
    }

    if (byteLength > maxBytes) {
        const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
        throw new ApiError(400, `Attachment exceeds maximum size of ${maxMb}MB`);
    }

    return {
        mimeType,
        byteLength,
        isImage,
        name: sanitizeFileName(fileName),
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

export const uploadAttachment = async (
    { dataUrl, name },
    { maxBytes = 8 * 1024 * 1024 } = {}
) => {
    const info = validateBase64Attachment(dataUrl, { fileName: name, maxBytes });

    if (info.isImage) {
        const uploadResponse = await cloudinary.uploader.upload(dataUrl, {
            resource_type: "image",
            folder: "linkchat/messages",
            transformation: [{ quality: "auto", fetch_format: "auto" }],
        });

        if (!uploadResponse?.secure_url) {
            throw new ApiError(500, "Failed to upload image attachment");
        }

        return {
            url: uploadResponse.secure_url,
            publicId: uploadResponse.public_id,
            name: info.name,
            mimeType: info.mimeType,
            size: info.byteLength,
            resourceType: "image",
        };
    }

    const uploadResponse = await cloudinary.uploader.upload(dataUrl, {
        resource_type: "raw",
        folder: "linkchat/files",
        use_filename: true,
        unique_filename: true,
        filename_override: info.name,
    });

    if (!uploadResponse?.secure_url) {
        throw new ApiError(500, "Failed to upload document attachment");
    }

    return {
        url: uploadResponse.secure_url,
        publicId: uploadResponse.public_id,
        name: info.name,
        mimeType: info.mimeType,
        size: info.byteLength,
        resourceType: "raw",
    };
};

export const deleteCloudinaryAsset = async (publicId, resourceType = "image") => {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    } catch (error) {
        console.warn("Cloudinary cleanup warning:", error?.message || error);
    }
};

export const deleteImage = async (publicId) => {
    await deleteCloudinaryAsset(publicId, "image");
};

export default cloudinary;

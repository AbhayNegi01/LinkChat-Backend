import crypto from "crypto";
import jwt from "jsonwebtoken";
import { User } from "../models/user.model.js";
import ApiError from "../utils/apiError.js";
import { config } from "../config.js";
import { deleteImage, uploadImage } from "../utils/cloudinary.js";
import { assertEmail, assertRequiredString } from "../validators/common.validator.js";

const PUBLIC_USER_PROJECTION = "-password -refreshToken -profilePicPublicId";

export const issueTokensForUser = async (userId) => {
    const user = await User.findById(userId);
    if (!user) {
        throw new ApiError(404, "User not found");
    }

    const accessToken = user.generateAccessToken();
    const refreshToken = user.generateRefreshToken();

    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    return { accessToken, refreshToken };
};

export const registerUser = async ({ fullName, email, password }) => {
    const cleanName = assertRequiredString(fullName, "Full name", { min: 2, max: 80 });
    const cleanEmail = assertEmail(email);

    if (typeof password !== "string" || password.length < 6) {
        throw new ApiError(400, "Password must be at least 6 characters");
    }
    if (password.length > 128) {
        throw new ApiError(400, "Password cannot exceed 128 characters");
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
        throw new ApiError(409, "User with this email already exists");
    }

    const created = await User.create({
        email: cleanEmail,
        fullName: cleanName,
        password,
    });

    return User.findById(created._id).select(PUBLIC_USER_PROJECTION);
};

export const authenticateUser = async ({ email, password }) => {
    const cleanEmail = assertEmail(email);
    if (typeof password !== "string" || !password) {
        throw new ApiError(400, "Password is required");
    }

    const user = await User.findOne({ email: cleanEmail }).select("+password");
    if (!user) {
        throw new ApiError(401, "Invalid credentials");
    }

    const valid = await user.isPasswordCorrect(password);
    if (!valid) {
        throw new ApiError(401, "Invalid credentials");
    }

    const { accessToken, refreshToken } = await issueTokensForUser(user._id);
    const safeUser = await User.findById(user._id).select(PUBLIC_USER_PROJECTION);

    return { user: safeUser, accessToken, refreshToken };
};

export const rotateRefreshToken = async (incomingRefreshToken) => {
    if (!incomingRefreshToken || typeof incomingRefreshToken !== "string") {
        throw new ApiError(401, "Unauthorized request");
    }

    let decoded;
    try {
        decoded = jwt.verify(incomingRefreshToken, config.refreshTokenSecret);
    } catch {
        throw new ApiError(401, "Invalid or expired refresh token");
    }

    const user = await User.findById(decoded?._id).select("+refreshToken");
    if (!user) {
        throw new ApiError(401, "Invalid refresh token");
    }

    if (incomingRefreshToken !== user.refreshToken) {
        throw new ApiError(401, "Refresh token is expired or already used");
    }

    const { accessToken, refreshToken } = await issueTokensForUser(user._id);
    const safeUser = await User.findById(user._id).select(PUBLIC_USER_PROJECTION);

    return { user: safeUser, accessToken, refreshToken };
};

export const revokeRefreshToken = async (userId) => {
    await User.findByIdAndUpdate(userId, {
        $unset: { refreshToken: 1 },
    });
};

export const authenticateDemoUser = async () => {
    if (process.env.DEMO_LOGIN_ENABLED === "false") {
        throw new ApiError(403, "Demo login is disabled");
    }

    const demoEmail = (process.env.DEMO_USER_EMAIL || "demo@linkchat.app")
        .trim()
        .toLowerCase();

    let user = await User.findOne({ email: demoEmail });

    if (!user) {
        const randomPassword = crypto.randomBytes(24).toString("hex");
        user = await User.create({
            email: demoEmail,
            fullName: "Demo User",
            bio: "Exploring LinkChat",
            password: randomPassword,
        });
    }

    const { accessToken, refreshToken } = await issueTokensForUser(user._id);
    const safeUser = await User.findById(user._id).select(PUBLIC_USER_PROJECTION);

    return { user: safeUser, accessToken, refreshToken };
};

export const updateUserProfile = async (userId, { fullName, bio, profilePic }) => {
    const updates = {};

    if (fullName !== undefined) {
        updates.fullName = assertRequiredString(fullName, "Full name", { min: 2, max: 80 });
    }

    if (bio !== undefined) {
        if (typeof bio !== "string") {
            throw new ApiError(400, "Bio must be a string");
        }
        const trimmedBio = bio.trim();
        if (trimmedBio.length > 160) {
            throw new ApiError(400, "Bio cannot exceed 160 characters");
        }
        updates.bio = trimmedBio;
    }

    let oldPublicId = null;
    if (profilePic !== undefined && profilePic !== null && profilePic !== "") {
        const currentUser = await User.findById(userId).select("+profilePicPublicId");
        oldPublicId = currentUser?.profilePicPublicId || null;

        const uploaded = await uploadImage(profilePic, {
            folder: "linkchat/avatars",
            maxBytes: 5 * 1024 * 1024,
        });
        updates.profilePic = uploaded.url;
        updates.profilePicPublicId = uploaded.publicId;
    }

    if (Object.keys(updates).length === 0) {
        throw new ApiError(400, "No profile updates provided");
    }

    const updatedUser = await User.findByIdAndUpdate(
        userId,
        { $set: updates },
        { new: true, runValidators: true }
    ).select(PUBLIC_USER_PROJECTION);

    if (oldPublicId && updates.profilePicPublicId && oldPublicId !== updates.profilePicPublicId) {
        await deleteImage(oldPublicId);
    }

    return updatedUser;
};

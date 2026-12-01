import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/apiError.js";
import ApiResponse from "../utils/apiResponse.js";
import { User } from "../models/user.model.js";
import {
    authenticateUser,
    registerUser,
    revokeRefreshToken,
    rotateRefreshToken,
    updateUserProfile,
} from "../services/auth.service.js";
import {
    getAccessCookieOptions,
    getClearCookieOptions,
    getRefreshCookieOptions,
} from "../utils/cookies.js";

const signup = asyncHandler(async (req, res) => {
    const { fullName, email, password } = req.body || {};
    const createdUser = await registerUser({ fullName, email, password });

    return res
        .status(201)
        .json(new ApiResponse(201, createdUser, "User registered successfully."));
});

const login = asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    const { user, accessToken, refreshToken } = await authenticateUser({
        email,
        password,
    });

    return res
        .status(200)
        .cookie("accessToken", accessToken, getAccessCookieOptions())
        .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
        .json(new ApiResponse(200, user, "User logged in successfully"));
});

const logout = asyncHandler(async (req, res) => {
    await revokeRefreshToken(req.user._id);
    const clearOptions = getClearCookieOptions();

    return res
        .status(200)
        .clearCookie("accessToken", clearOptions)
        .clearCookie("refreshToken", clearOptions)
        .json(new ApiResponse(200, {}, "User is logged out"));
});

const refreshAccessToken = asyncHandler(async (req, res) => {
    const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    const { accessToken, refreshToken } = await rotateRefreshToken(incomingRefreshToken);

    return res
        .status(200)
        .cookie("accessToken", accessToken, getAccessCookieOptions())
        .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
        .json(
            new ApiResponse(
                200,
                { accessToken, refreshToken },
                "Access token refreshed"
            )
        );
});

const updateProfile = asyncHandler(async (req, res) => {
    const { profilePic } = req.body || {};
    if (!profilePic) {
        throw new ApiError(400, "Profile picture is required.");
    }

    const user = await updateUserProfile(req.user._id, { profilePic });

    return res
        .status(200)
        .json(new ApiResponse(200, user, "User profile is updated successfully."));
});

const getCurrentUser = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select("-password -refreshToken");
    return res
        .status(200)
        .json(new ApiResponse(200, user, "current user fetched successfully"));
});

export {
    signup,
    login,
    logout,
    refreshAccessToken,
    updateProfile,
    getCurrentUser,
};

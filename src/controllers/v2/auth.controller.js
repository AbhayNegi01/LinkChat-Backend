import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/apiResponse.js";
import {
    authenticateDemoUser,
    authenticateUser,
    issueTokensForUser,
    registerUser,
    revokeRefreshToken,
    rotateRefreshToken,
} from "../../services/auth.service.js";
import {
    getAccessCookieOptions,
    getClearCookieOptions,
    getRefreshCookieOptions,
} from "../../utils/cookies.js";

export const signupV2 = asyncHandler(async (req, res) => {
    const { fullName, email, password } = req.body || {};
    const user = await registerUser({ fullName, email, password });
    const { accessToken, refreshToken } = await issueTokensForUser(user._id);

    return res
        .status(201)
        .cookie("accessToken", accessToken, getAccessCookieOptions())
        .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
        .json(new ApiResponse(201, { user }, "Account created successfully."));
});

export const loginV2 = asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    const { user, accessToken, refreshToken } = await authenticateUser({
        email,
        password,
    });

    return res
        .status(200)
        .cookie("accessToken", accessToken, getAccessCookieOptions())
        .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
        .json(new ApiResponse(200, { user }, "Logged in successfully."));
});

export const logoutV2 = asyncHandler(async (req, res) => {
    await revokeRefreshToken(req.user._id);
    const clearOptions = getClearCookieOptions();

    return res
        .status(200)
        .clearCookie("accessToken", clearOptions)
        .clearCookie("refreshToken", clearOptions)
        .json(new ApiResponse(200, null, "Logged out successfully."));
});

export const refreshSessionV2 = asyncHandler(async (req, res) => {
    const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    const { user, accessToken, refreshToken } = await rotateRefreshToken(incomingRefreshToken);

    return res
        .status(200)
        .cookie("accessToken", accessToken, getAccessCookieOptions())
        .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
        .json(new ApiResponse(200, { user }, "Session refreshed."));
});

export const getMeV2 = asyncHandler(async (req, res) => {
    return res
        .status(200)
        .json(new ApiResponse(200, { user: req.user }, "Current user fetched."));
});

export const demoLoginV2 = asyncHandler(async (_req, res) => {
    const { user, accessToken, refreshToken } = await authenticateDemoUser();

    return res
        .status(200)
        .cookie("accessToken", accessToken, getAccessCookieOptions())
        .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
        .json(new ApiResponse(200, { user }, "Signed in with demo account."));
});

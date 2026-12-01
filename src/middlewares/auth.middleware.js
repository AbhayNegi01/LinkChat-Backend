import ApiError from "../utils/apiError.js";
import asyncHandler from "../utils/asyncHandler.js";
import jwt from "jsonwebtoken";
import { User } from "../models/user.model.js";
import { config } from "../config.js";

export const extractBearerOrCookieToken = (req) => {
    const cookieToken = req.cookies?.accessToken;
    if (cookieToken) return cookieToken;

    const authHeader = req.header("Authorization");
    if (authHeader && /^Bearer\s+/i.test(authHeader)) {
        return authHeader.replace(/^Bearer\s+/i, "").trim();
    }

    return null;
};

export const verifyJWT = asyncHandler(async (req, _res, next) => {
    const token = extractBearerOrCookieToken(req);

    if (!token) {
        throw new ApiError(401, "Unauthorized request");
    }

    let decodedToken;
    try {
        decodedToken = jwt.verify(token, config.accessTokenSecret);
    } catch (error) {
        const message = error?.name === "TokenExpiredError"
            ? "Access token expired"
            : "Invalid access token";
        throw new ApiError(401, message);
    }

    const user = await User.findById(decodedToken?._id).select("-password -refreshToken");

    if (!user) {
        throw new ApiError(401, "User not found");
    }

    req.user = user;
    next();
});

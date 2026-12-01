import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/apiResponse.js";
import ApiError from "../../utils/apiError.js";
import { User } from "../../models/user.model.js";
import { updateUserProfile } from "../../services/auth.service.js";
import { assertValidObjectId } from "../../validators/common.validator.js";

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const listUsersV2 = asyncHandler(async (req, res) => {
    const search = typeof req.query?.search === "string" ? req.query.search.trim() : "";

    const filter = {
        _id: { $ne: req.user._id },
    };

    if (search) {
        const regex = new RegExp(escapeRegex(search), "i");
        filter.$or = [{ fullName: regex }, { email: regex }];
    }

    const users = await User.find(filter)
        .select("fullName email profilePic bio lastSeen createdAt")
        .sort({ fullName: 1 })
        .limit(100)
        .lean();

    return res
        .status(200)
        .json(new ApiResponse(200, { users }, "Users fetched successfully."));
});

export const getUserByIdV2 = asyncHandler(async (req, res) => {
    const { userId } = req.params;
    assertValidObjectId(userId, "user ID");

    const user = await User.findById(userId)
        .select("fullName email profilePic bio lastSeen createdAt")
        .lean();

    if (!user) {
        throw new ApiError(404, "User not found");
    }

    return res
        .status(200)
        .json(new ApiResponse(200, { user }, "User fetched successfully."));
});

export const updateProfileV2 = asyncHandler(async (req, res) => {
    const { fullName, bio, profilePic } = req.body || {};
    const user = await updateUserProfile(req.user._id, { fullName, bio, profilePic });

    return res
        .status(200)
        .json(new ApiResponse(200, { user }, "Profile updated successfully."));
});

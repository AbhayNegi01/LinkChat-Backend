import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new Schema(
    {
        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
            match: [EMAIL_REGEX, "Please enter a valid email address"],
        },
        fullName: {
            type: String,
            required: [true, "Full name is required"],
            trim: true,
            minlength: [2, "Full name must be at least 2 characters"],
            maxlength: [80, "Full name cannot exceed 80 characters"],
        },
        password: {
            type: String,
            required: [true, "Password is required"],
            minlength: [6, "Password must be at least 6 characters"],
            select: false,
        },
        profilePic: {
            type: String,
            default: "",
        },
        profilePicPublicId: {
            type: String,
            default: "",
            select: false,
        },
        bio: {
            type: String,
            default: "Hey there! I am using LinkChat.",
            trim: true,
            maxlength: [160, "Bio cannot exceed 160 characters"],
        },
        lastSeen: {
            type: Date,
            default: Date.now,
        },
        refreshToken: {
            type: String,
            select: false,
        },
    },
    { timestamps: true }
);

userSchema.index({ fullName: "text", email: "text" });

userSchema.pre("save", async function (next) {
    if (!this.isModified("password")) {
        return next();
    }

    this.password = await bcrypt.hash(this.password, 10);
    next();
});

userSchema.methods.isPasswordCorrect = async function (password) {
    return await bcrypt.compare(password, this.password);
};

userSchema.methods.generateAccessToken = function () {
    return jwt.sign(
        {
            _id: this._id,
            email: this.email,
            fullName: this.fullName,
        },
        config.accessTokenSecret,
        {
            expiresIn: config.accessTokenExpiry,
        }
    );
};

userSchema.methods.generateRefreshToken = function () {
    return jwt.sign(
        {
            _id: this._id,
        },
        config.refreshTokenSecret,
        {
            expiresIn: config.refreshTokenExpiry,
        }
    );
};

export const User = mongoose.model("User", userSchema);

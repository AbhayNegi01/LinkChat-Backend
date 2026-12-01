import { config } from "../config.js";

const UNIT_MS = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
};

export const parseExpiryToMs = (expiry, fallbackMs) => {
    if (typeof expiry === "number" && Number.isFinite(expiry)) {
        return expiry * 1000;
    }

    if (typeof expiry === "string") {
        const trimmed = expiry.trim();
        const match = /^(\d+)([smhd])$/i.exec(trimmed);
        if (match) {
            const value = Number(match[1]);
            const unit = match[2].toLowerCase();
            return value * UNIT_MS[unit];
        }
        const numeric = Number(trimmed);
        if (Number.isFinite(numeric) && numeric > 0) {
            return numeric * 1000;
        }
    }

    return fallbackMs;
};

export const getCookieOptions = ({ maxAge } = {}) => {
    const options = {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: config.isProduction ? "none" : "lax",
        path: "/",
    };

    if (typeof maxAge === "number" && Number.isFinite(maxAge)) {
        options.maxAge = maxAge;
    }

    return options;
};

export const getAccessCookieOptions = () =>
    getCookieOptions({
        maxAge: parseExpiryToMs(config.accessTokenExpiry, 15 * 60 * 1000),
    });

export const getRefreshCookieOptions = () =>
    getCookieOptions({
        maxAge: parseExpiryToMs(config.refreshTokenExpiry, 7 * 24 * 60 * 60 * 1000),
    });

export const getClearCookieOptions = () => getCookieOptions();

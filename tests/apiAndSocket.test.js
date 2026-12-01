import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || "test-access-secret";
process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || "test-refresh-secret";
process.env.MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/linkchat_test";

const { createApp } = await import("../src/app.js");
const { initSocket } = await import("../src/utils/socket.js");
const { User } = await import("../src/models/user.model.js");

const startTestServer = async () => {
    const app = createApp();
    const server = http.createServer(app);
    initSocket(server);

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    return {
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
    };
};

test("API health, 404, and auth guards work for v1 and v2 routes", async () => {
    const { server, baseUrl } = await startTestServer();

    try {
        const healthRes = await fetch(`${baseUrl}/api/health`);
        assert.equal(healthRes.status, 200);
        const healthJson = await healthRes.json();
        assert.equal(healthJson.success, true);

        const missingRes = await fetch(`${baseUrl}/api/v2/does-not-exist`);
        assert.equal(missingRes.status, 404);

        const v1Protected = await fetch(`${baseUrl}/api/v1/user/current-user`);
        assert.equal(v1Protected.status, 401);

        const v2Protected = await fetch(`${baseUrl}/api/v2/auth/me`);
        assert.equal(v2Protected.status, 401);

        const v2Convs = await fetch(`${baseUrl}/api/v2/conversations`);
        assert.equal(v2Convs.status, 401);

        const v1SignupBad = await fetch(`${baseUrl}/api/v1/user/signup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
        });
        assert.equal(v1SignupBad.status, 400);

        const v2SignupBad = await fetch(`${baseUrl}/api/v2/auth/signup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fullName: "A", email: "bad", password: "123" }),
        });
        assert.equal(v2SignupBad.status, 400);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

test("verifyJWT authenticates Bearer token and populates req.user without secrets", async () => {
    const { server, baseUrl } = await startTestServer();
    const originalFindById = User.findById;

    const fakeUser = {
        _id: "657f1f77bcf86cd799439011",
        email: "alex@example.com",
        fullName: "Alex Rivera",
        profilePic: "",
        bio: "Hello",
    };

    User.findById = () => ({
        select: async () => fakeUser,
    });

    try {
        const token = jwt.sign(
            { _id: fakeUser._id, email: fakeUser.email, fullName: fakeUser.fullName },
            process.env.ACCESS_TOKEN_SECRET,
            { expiresIn: "10m" }
        );

        const meRes = await fetch(`${baseUrl}/api/v2/auth/me`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(meRes.status, 200);
        const meJson = await meRes.json();
        assert.equal(meJson.success, true);
        assert.equal(meJson.data.user.email, "alex@example.com");
        assert.equal(meJson.data.user.password, undefined);
    } finally {
        User.findById = originalFindById;
        await new Promise((resolve) => server.close(resolve));
    }
});

test("POST /api/v2/auth/demo signs in demo user and respects DEMO_LOGIN_ENABLED", async () => {
    const { server, baseUrl } = await startTestServer();
    const originalFindOne = User.findOne;
    const originalFindById = User.findById;
    const originalDemoFlag = process.env.DEMO_LOGIN_ENABLED;

    const fakeDemoUser = {
        _id: "657f1f77bcf86cd799439099",
        email: "demo@linkchat.app",
        fullName: "Demo User",
        bio: "Exploring LinkChat",
        profilePic: "",
        refreshToken: "",
        generateAccessToken() {
            return jwt.sign(
                { _id: this._id, email: this.email, fullName: this.fullName },
                process.env.ACCESS_TOKEN_SECRET,
                { expiresIn: "10m" }
            );
        },
        generateRefreshToken() {
            return jwt.sign(
                { _id: this._id },
                process.env.REFRESH_TOKEN_SECRET,
                { expiresIn: "1d" }
            );
        },
        async save() {
            return this;
        },
    };

    User.findOne = async () => fakeDemoUser;
    User.findById = () => {
        const result = Promise.resolve(fakeDemoUser);
        result.select = async () => ({
            _id: fakeDemoUser._id,
            email: fakeDemoUser.email,
            fullName: fakeDemoUser.fullName,
            bio: fakeDemoUser.bio,
            profilePic: fakeDemoUser.profilePic,
        });
        return result;
    };

    try {
        const res = await fetch(`${baseUrl}/api/v2/auth/demo`, { method: "POST" });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.success, true);
        assert.equal(body.data.user.email, "demo@linkchat.app");
        const setCookie = res.headers.get("set-cookie") || "";
        assert.match(setCookie, /accessToken=/);
        assert.match(setCookie, /refreshToken=/);

        process.env.DEMO_LOGIN_ENABLED = "false";
        const disabledRes = await fetch(`${baseUrl}/api/v2/auth/demo`, { method: "POST" });
        assert.equal(disabledRes.status, 403);
    } finally {
        User.findOne = originalFindOne;
        User.findById = originalFindById;
        if (originalDemoFlag === undefined) {
            delete process.env.DEMO_LOGIN_ENABLED;
        } else {
            process.env.DEMO_LOGIN_ENABLED = originalDemoFlag;
        }
        await new Promise((resolve) => server.close(resolve));
    }
});

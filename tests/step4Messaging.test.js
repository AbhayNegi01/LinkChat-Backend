import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || "test-access-secret";
process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || "test-refresh-secret";
process.env.MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/linkchat_test";

const { createApp } = await import("../src/app.js");
const { initSocket, markPendingMessagesDelivered } = await import("../src/utils/socket.js");
const { serializeMessage } = await import("../src/services/message.service.js");
const { User } = await import("../src/models/user.model.js");
const { Conversation } = await import("../src/models/conversation.model.js");
const { Message } = await import("../src/models/message.model.js");

const USER_A = "657f1f77bcf86cd799439011";
const USER_B = "657f1f77bcf86cd799439022";
const CONV_ID = "657f1f77bcf86cd799439033";
const MSG_ID = "657f1f77bcf86cd799439044";

const startServerWithAuthUser = async (userId = USER_A) => {
    const app = createApp();
    const server = http.createServer(app);
    initSocket(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const token = jwt.sign(
        { _id: userId, email: "user@example.com", fullName: "Test User" },
        process.env.ACCESS_TOKEN_SECRET,
        { expiresIn: "10m" }
    );
    return {
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        token,
    };
};

test("serializeMessage strips Cloudinary publicIds and masks deleted content", () => {
    const clean = serializeMessage({
        _id: MSG_ID,
        text: "Hello",
        imagePublicId: "secret-img-id",
        attachments: [{ url: "https://cdn/doc.pdf", publicId: "secret-doc-id", name: "doc.pdf" }],
        deletedForEveryone: false,
    });
    assert.equal(clean.imagePublicId, undefined);
    assert.equal(clean.attachments[0].publicId, undefined);
    assert.equal(clean.text, "Hello");

    const deleted = serializeMessage({
        _id: MSG_ID,
        text: "Secret",
        image: "https://cdn/img.png",
        attachments: [{ url: "https://cdn/doc.pdf", name: "doc.pdf" }],
        reactions: [{ emoji: "👍", userId: USER_A }],
        deletedForEveryone: true,
    });
    assert.equal(deleted.text, "");
    assert.equal(deleted.image, null);
    assert.deepEqual(deleted.attachments, []);
    assert.deepEqual(deleted.reactions, []);
});

test("Step 4 message endpoints enforce validation and ownership authorization", async () => {
    const { server, baseUrl, token } = await startServerWithAuthUser(USER_A);

    const origUserFindById = User.findById;
    const origConvFindOne = Conversation.findOne;
    const origMsgFindById = Message.findById;

    User.findById = () => ({
        select: async () => ({
            _id: USER_A,
            email: "a@example.com",
            fullName: "User A",
        }),
    });

    Conversation.findOne = async () => ({
        _id: CONV_ID,
        participants: [{ user: USER_A }, { user: USER_B }],
    });

    try {
        // 1. Edit message owned by USER_B -> 403
        origMsgFindById &&
            (Message.findById = async () => ({
                _id: MSG_ID,
                conversationId: CONV_ID,
                senderId: USER_B,
                text: "Not yours",
                deletedForEveryone: false,
            }));

        const editForbidden = await fetch(`${baseUrl}/api/v2/messages/${MSG_ID}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ text: "Tampered" }),
        });
        assert.equal(editForbidden.status, 403);

        // 2. Edit with empty text -> 400
        const editEmpty = await fetch(`${baseUrl}/api/v2/messages/${MSG_ID}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ text: "   " }),
        });
        assert.equal(editEmpty.status, 400);

        // 3. Delete for everyone by non-owner -> 403
        Message.findById = () => ({
            select: async () => ({
                _id: MSG_ID,
                conversationId: CONV_ID,
                senderId: USER_B,
                deletedForEveryone: false,
            }),
        });

        const deleteForbidden = await fetch(
            `${baseUrl}/api/v2/messages/${MSG_ID}?scope=everyone`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            }
        );
        assert.equal(deleteForbidden.status, 403);

        // 4. Invalid delete scope -> 400
        const deleteBadScope = await fetch(
            `${baseUrl}/api/v2/messages/${MSG_ID}?scope=all`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            }
        );
        assert.equal(deleteBadScope.status, 400);

        // 5. Reaction with empty emoji -> 400
        const badReaction = await fetch(`${baseUrl}/api/v2/messages/${MSG_ID}/reactions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ emoji: "  " }),
        });
        assert.equal(badReaction.status, 400);

        // 6. Search without query -> 400
        const badSearch = await fetch(`${baseUrl}/api/v2/messages/${CONV_ID}/search`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(badSearch.status, 400);

        // 7. Forward with no targets -> 400
        Message.findById = () => ({
            lean: async () => ({
                _id: MSG_ID,
                conversationId: CONV_ID,
                senderId: USER_A,
                text: "Hello",
                deletedForEveryone: false,
                deletedFor: [],
            }),
        });
        const badForward = await fetch(`${baseUrl}/api/v2/messages/${MSG_ID}/forward`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ targetConversationIds: [], targetUserIds: [] }),
        });
        assert.equal(badForward.status, 400);
    } finally {
        User.findById = origUserFindById;
        Conversation.findOne = origConvFindOne;
        Message.findById = origMsgFindById;
        await new Promise((resolve) => server.close(resolve));
    }
});

test("markPendingMessagesDelivered updates pending messages and returns affected conversation IDs", async () => {
    const origDistinct = Message.distinct;
    const origUpdateMany = Message.updateMany;

    let updateManyFilter = null;
    let updateManyUpdate = null;

    Message.distinct = async () => [CONV_ID];
    Message.updateMany = async (filter, update) => {
        updateManyFilter = filter;
        updateManyUpdate = update;
        return { modifiedCount: 2 };
    };

    try {
        const affected = await markPendingMessagesDelivered(USER_B, [CONV_ID]);
        assert.deepEqual(affected, [CONV_ID]);
        assert.deepEqual(updateManyUpdate, { $addToSet: { deliveredTo: USER_B } });
        assert.equal(updateManyFilter.senderId.$ne, USER_B);
    } finally {
        Message.distinct = origDistinct;
        Message.updateMany = origUpdateMany;
    }
});

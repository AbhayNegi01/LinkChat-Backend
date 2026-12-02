import test from "node:test";
import assert from "node:assert/strict";

process.env.ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || "test-access-secret";
process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || "test-refresh-secret";
process.env.MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/linkchat_test";

const { sanitizeRequest } = await import("../src/middlewares/sanitize.middleware.js");
const { validateBase64Image, validateBase64Attachment } = await import(
    "../src/utils/cloudinary.js"
);
const {
    assertEmail,
    assertRequiredString,
    assertValidObjectId,
} = await import("../src/validators/common.validator.js");
const { parseExpiryToMs, getCookieOptions } = await import("../src/utils/cookies.js");
const { buildDirectKey } = await import("../src/models/conversation.model.js");
const { default: errorHandler } = await import("../src/middlewares/error.middleware.js");
const { default: ApiError } = await import("../src/utils/apiError.js");

test("sanitizeRequest strips MongoDB operator keys recursively", () => {
    const req = {
        body: {
            email: "user@example.com",
            $ne: "hack",
            nested: { "a.b": 1, $gt: "", safe: "ok" },
        },
        query: { $where: "1==1", search: "alex" },
        params: { id: "123" },
    };

    let nextCalled = false;
    sanitizeRequest(req, {}, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(req.body, {
        email: "user@example.com",
        nested: { safe: "ok" },
    });
    assert.deepEqual(req.query, { search: "alex" });
});

test("validateBase64Image validates MIME type and size", () => {
    const onePxPng =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    const info = validateBase64Image(onePxPng, { maxBytes: 1024 });
    assert.equal(info.mimeType, "image/png");
    assert.ok(info.byteLength > 0);

    assert.throws(
        () => validateBase64Image("data:text/html;base64,PHNjcmlwdD4=", { maxBytes: 1024 }),
        (err) => err instanceof ApiError && err.statusCode === 400
    );

    assert.throws(
        () => validateBase64Image(onePxPng, { maxBytes: 10 }),
        (err) => err instanceof ApiError && err.statusCode === 400
    );
});

test("validateBase64Attachment validates document MIME types and sanitizes filenames", () => {
    const samplePdf = "data:application/pdf;base64,JVBERi0xLjQK";
    const info = validateBase64Attachment(samplePdf, {
        fileName: "../../notes<script>.pdf",
        maxBytes: 1024,
    });
    assert.equal(info.mimeType, "application/pdf");
    assert.equal(info.isImage, false);
    assert.equal(info.name, "notes_script_.pdf");

    const sampleTxt = "data:text/plain;charset=utf-8;base64,SGVsbG8=";
    const txtInfo = validateBase64Attachment(sampleTxt, {
        fileName: "readme.txt",
        maxBytes: 1024,
    });
    assert.equal(txtInfo.mimeType, "text/plain");

    assert.throws(
        () =>
            validateBase64Attachment("data:text/html;base64,PGh0bWw+", {
                fileName: "evil.html",
            }),
        (err) => err instanceof ApiError && err.statusCode === 400
    );
});

test("common validators validate ObjectIds, emails, and strings", () => {
    assert.doesNotThrow(() => assertValidObjectId("507f1f77bcf86cd799439011", "user ID"));
    assert.throws(
        () => assertValidObjectId("not-an-id", "user ID"),
        (err) => err instanceof ApiError && err.statusCode === 400
    );

    assert.equal(assertEmail("  Alex@Example.COM "), "alex@example.com");
    assert.throws(() => assertEmail("invalid-email"), ApiError);

    assert.equal(assertRequiredString("  LinkChat  ", "Name", { min: 2 }), "LinkChat");
    assert.throws(() => assertRequiredString("   ", "Name"), ApiError);
});

test("cookie helpers parse expiry strings and enforce httpOnly", () => {
    assert.equal(parseExpiryToMs("15m", 0), 15 * 60 * 1000);
    assert.equal(parseExpiryToMs("7d", 0), 7 * 24 * 60 * 60 * 1000);

    const opts = getCookieOptions({ maxAge: 5000 });
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.maxAge, 5000);
});

test("buildDirectKey produces identical key regardless of user order", () => {
    const a = "657f1f77bcf86cd799439011";
    const b = "657f1f77bcf86cd799439022";
    assert.equal(buildDirectKey(a, b), buildDirectKey(b, a));
});

test("errorHandler normalizes Mongoose errors into appropriate HTTP responses", () => {
    const createMockRes = () => {
        const res = {
            statusCode: 200,
            body: null,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(payload) {
                this.body = payload;
                return this;
            },
        };
        return res;
    };

    const castRes = createMockRes();
    errorHandler({ name: "CastError", path: "id" }, {}, castRes, () => {});
    assert.equal(castRes.statusCode, 400);
    assert.equal(castRes.body.success, false);

    const dupRes = createMockRes();
    errorHandler({ code: 11000, keyPattern: { email: 1 } }, {}, dupRes, () => {});
    assert.equal(dupRes.statusCode, 409);
    assert.match(dupRes.body.message, /email already exists/i);
});

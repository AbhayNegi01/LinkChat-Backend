import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import {
    getConversationsV2,
    getSharedMediaV2,
    markConversationReadV2,
    resolveDirectConversationV2,
    updateConversationPreferencesV2,
} from "../../controllers/v2/conversation.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getConversationsV2);
router.post("/direct/:userId", resolveDirectConversationV2);
router.patch("/:conversationId/preferences", updateConversationPreferencesV2);
router.post("/:conversationId/read", markConversationReadV2);
router.get("/:conversationId/media", getSharedMediaV2);

export default router;

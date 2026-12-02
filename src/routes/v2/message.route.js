import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import {
    deleteMessageV2,
    editMessageV2,
    forwardMessageV2,
    getMessagesV2,
    searchMessagesV2,
    sendMessageV2,
    toggleReactionV2,
} from "../../controllers/v2/message.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/:conversationId/search", searchMessagesV2);
router.get("/:conversationId", getMessagesV2);
router.post("/:conversationId", sendMessageV2);

router.patch("/:messageId", editMessageV2);
router.delete("/:messageId", deleteMessageV2);
router.post("/:messageId/reactions", toggleReactionV2);
router.post("/:messageId/forward", forwardMessageV2);

export default router;

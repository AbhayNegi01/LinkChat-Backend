import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import {
    getMessagesV2,
    sendMessageV2,
} from "../../controllers/v2/message.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/:conversationId", getMessagesV2);
router.post("/:conversationId", sendMessageV2);

export default router;

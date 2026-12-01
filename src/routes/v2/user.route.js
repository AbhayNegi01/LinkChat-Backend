import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import {
    getUserByIdV2,
    listUsersV2,
    updateProfileV2,
} from "../../controllers/v2/user.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", listUsersV2);
router.patch("/profile", updateProfileV2);
router.get("/:userId", getUserByIdV2);

export default router;

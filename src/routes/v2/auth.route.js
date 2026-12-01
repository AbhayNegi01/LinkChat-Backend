import { Router } from "express";
import { verifyJWT } from "../../middlewares/auth.middleware.js";
import {
    demoLoginV2,
    getMeV2,
    loginV2,
    logoutV2,
    refreshSessionV2,
    signupV2,
} from "../../controllers/v2/auth.controller.js";

const router = Router();

router.post("/signup", signupV2);
router.post("/login", loginV2);
router.post("/demo", demoLoginV2);
router.post("/refresh", refreshSessionV2);
router.post("/logout", verifyJWT, logoutV2);
router.get("/me", verifyJWT, getMeV2);

export default router;

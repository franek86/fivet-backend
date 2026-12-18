import express from "express";

import { createFavorite, getMyFavorites } from "../controllers/favoriteController";
import { authenticateUser, requireRole } from "../middleware/verifyToken";

const router = express.Router();

router.post("/", authenticateUser, requireRole("BUYER"), createFavorite);
router.get("/", authenticateUser, requireRole("BUYER"), getMyFavorites);

export default router;

import express from "express";

import { deleteNotification, getNotifications, updateUnreadNotification } from "../controllers/notificationController";
import { authenticateUser } from "../middleware/verifyToken";

const router = express.Router();

router.get("/", authenticateUser, getNotifications);
router.put("/:id/read", authenticateUser, updateUnreadNotification);
router.delete("/:id", authenticateUser, deleteNotification);

export default router;

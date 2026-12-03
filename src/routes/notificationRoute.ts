import express from "express";

import {
  deleteAllNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsAsRead,
  updateUnreadNotification,
} from "../controllers/notificationController";
import { authenticateUser } from "../middleware/verifyToken";

const router = express.Router();

router.get("/", authenticateUser, getNotifications);
router.patch("/read-all", authenticateUser, markAllNotificationsAsRead);
router.put("/:id/read", authenticateUser, updateUnreadNotification);
router.delete("/:id", authenticateUser, deleteNotification);
router.delete("/", authenticateUser, deleteAllNotifications);

export default router;

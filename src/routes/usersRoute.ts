import express from "express";

import { authenticateUser, requireRole } from "../middleware/verifyToken";
import {
  getAllOwners,
  getAllUsers,
  getSingleUserProfile,
  getVerifiedBrokerList,
  updateVerifyUserByAdmin,
} from "../controllers/usersController";
import { requirePlan } from "../middleware/requirePlan";
const router = express.Router();

router.get("/", authenticateUser, getAllUsers);
router.get("/verify-owners", authenticateUser, requireRole("BROKER"), getAllOwners);
router.get("/verified-brokers", authenticateUser, requireRole("OWNER"), requirePlan("findBrokers"), getVerifiedBrokerList);
router.get("/:id", authenticateUser, requireRole("ADMIN"), getSingleUserProfile);
router.patch("/verify-user-account", authenticateUser, requireRole("ADMIN"), updateVerifyUserByAdmin);

export default router;

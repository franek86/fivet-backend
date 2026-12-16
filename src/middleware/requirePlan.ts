import { NextFunction, Request, Response } from "express";
import { PLAN_LIMITS, PlanFeature } from "../config/plans";
import { getUserPlan } from "../services/plan.service";

export const requirePlan = (feature: PlanFeature) => async (req: Request, res: Response, next: NextFunction) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });
  if (req.user?.role === "ADMIN") return next();

  try {
    const plan = await getUserPlan(userId);
    if (!PLAN_LIMITS[plan][feature]) {
      return res.status(403).json({
        message: "Upgrade your plan to use this feature.",
        code: "PLAN_UPGRADE_REQUIRED",
      });
    }
    next();
  } catch (error) {
    console.error("Plan check failed:", error);
    res.status(500).json({ message: "Could not verify plan" });
  }
};

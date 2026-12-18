import prisma from "../prismaClient";
import { Plan, PLAN_LIMITS } from "../config/plans";

export const getUserPlan = async (userId: string): Promise<Plan> => {
  const sub = await prisma.subscription.findFirst({
    where: { userId, status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    select: { plan: true },
  });
  return (sub?.plan as Plan) ?? "STARTER";
};

export const getPlanLimits = (plan: Plan) => ({
  maxShips: PLAN_LIMITS[plan].maxShips,
  maxImages: PLAN_LIMITS[plan].maxImages,
});

export class PlanLimitError extends Error {
  constructor(
    public code: "SHIP_LIMIT_REACHED" | "PLAN_UPGRADE_REQUIRED",
    message: string,
  ) {
    super(message);
  }
}

const startOfMonth = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

export const getShipQuota = async (userId: string) => {
  const plan = await getUserPlan(userId);
  const limit = PLAN_LIMITS[plan].shipsPerMonth;
  const used = await prisma.ship.count({
    where: { listedById: userId, createdAt: { gte: startOfMonth() } },
  });
  return { plan, limit, used, remaining: Math.max(0, limit - used) };
};

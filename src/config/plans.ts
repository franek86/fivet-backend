export const PLAN_LIMITS = {
  STARTER: { shipsPerMonth: 2, chat: false, findBrokers: false },
  STANDARD: { shipsPerMonth: 5, chat: true, findBrokers: true },
  PREMIUM: { shipsPerMonth: 20, chat: true, findBrokers: true },
} as const;

export type Plan = keyof typeof PLAN_LIMITS;
export type PlanFeature = "chat" | "findBrokers";

export const PLAN_LIMITS = {
  STARTER: { shipsPerMonth: 2, maxShips: 2, maxImages: null, chat: false, findBrokers: false },
  STANDARD: { shipsPerMonth: 5, maxShips: 5, maxImages: 10, chat: true, findBrokers: true },
  PREMIUM: { shipsPerMonth: 20, maxShips: 20, maxImages: null, chat: true, findBrokers: true },
} as const;

export type Plan = keyof typeof PLAN_LIMITS;
export type PlanFeature = "chat" | "findBrokers";

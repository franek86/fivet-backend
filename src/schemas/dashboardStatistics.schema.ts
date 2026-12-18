import { z } from "zod";

export const DASHBOARD_PERIODS = ["TODAY", "LAST_3_DAYS", "LAST_30_DAYS", "LAST_70_DAYS", "LAST_90_DAYS"] as const;

export const dashboardStatisticsQuerySchema = z.object({
  period: z.enum(DASHBOARD_PERIODS).optional(),
});

export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

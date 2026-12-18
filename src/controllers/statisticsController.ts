import type { Request, Response, NextFunction } from "express";
import { AuthError, ValidationError } from "../helpers/error.helpers";
import { dashboardStatisticsQuerySchema } from "../schemas/dashboardStatistics.schema";

import {
  RevenuePeriod,
  serivceBrokerDashboard,
  serivceOwnerDashboard,
  serviceAdminDashboard,
  serviceDashboardStatistics,
  serviceRevenue,
  serviceUsersByCountry,
} from "../services/statistic.service";

export const revenuePeriods = ["weekly", "monthly", "yearly"];

export const getAdminDashboard = async (_req: Request, res: Response) => {
  try {
    const data = await serviceAdminDashboard();

    res.status(200).json(data);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const getRevenue = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const period = req.query.period ?? "monthly";

    if (typeof period !== "string" || !revenuePeriods.includes(period)) {
      res.status(400).json({
        success: false,
        message: "Invalid period. Use weekly, monthly or yearly.",
      });
      return;
    }

    const revenue = await serviceRevenue(period as RevenuePeriod);

    res.status(200).json({
      success: true,
      revenue,
    });
  } catch (error) {
    next(error);
  }
};

export const getUsersByCountry = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await serviceUsersByCountry();

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const getBrokerDashboard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      throw new AuthError("Unauthorized");
    }

    const data = await serivceBrokerDashboard(userId);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const getOwnerDashboard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      throw new AuthError("Unauthorized");
    }

    const data = await serivceOwnerDashboard(userId);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const getDashboardStatistics = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      throw new AuthError("Unauthorized");
    }

    const parsed = dashboardStatisticsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ValidationError("Invalid query", parsed.error.flatten().fieldErrors);
    }

    const data = await serviceDashboardStatistics(userId, parsed.data.period);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

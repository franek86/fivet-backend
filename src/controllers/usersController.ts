import { Request, Response, NextFunction } from "express";
import { Prisma, Role, VerificationStatus } from "@prisma/client";
import prisma from "../prismaClient";

import { buildPageMeta } from "../utils/pagination";
import { ValidationError } from "../helpers/error.helpers";
import { logger } from "../config/logger";
import { UpdateVerifyUserSchema } from "../schemas/updateVerifyUser.schema";
import { onlineUsers } from "../services/socket.service";
import { BrokersQuerySchema, idParamsSchema, OwnersQuerySchema, UserFilterSchema, UserFilterType } from "../schemas/user.schema";
import { sendUserNotification } from "./notificationController";
import { emitToRoom } from "../socket/emit";
import { rooms } from "../socket/rooms";

/* GET ALL USERS, ADMIN ONLY */
export const getAllUsers = async (req: Request, res: Response) => {
  try {
    const result = UserFilterSchema.safeParse(req.query);
    if (!result.success) {
      res.status(400).json({
        message: "Invalid filters",
        errors: result.error.flatten(),
      });

      return;
    }

    const filters = result.data;
    const skip = (filters.page - 1) * filters.limit;

    const where: Prisma.UserWhereInput = {
      ...(filters.search
        ? {
            OR: [
              { fullName: { contains: filters.search, mode: "insensitive" } },
              { email: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(filters.plan?.length ? { subscription: { some: { plan: { in: filters.plan } } } } : {}),
      ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(filters.role?.length ? { role: { in: filters.role } } : {}),
      ...(filters.createdFrom || filters.createdTo
        ? {
            createdAt: {
              ...(filters.createdFrom ? { gte: filters.createdFrom } : {}),
              ...(filters.createdTo ? { lte: filters.createdTo } : {}),
            },
          }
        : {}),
    };

    const [users, totalUsers] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: filters.limit,
        orderBy: { [filters.sortBy]: filters.order },
        select: {
          id: true,
          fullName: true,
          email: true,
          isActive: true,
          subscription: {
            select: {
              plan: true,
            },
          },
          lastLogin: true,
          avatar: true,
          createdAt: true,
          brokerProfile: true,
          ownerProfile: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    const meta = buildPageMeta(totalUsers, filters.page, filters.limit);

    const usersWithStatus = users.map((u: any) => ({
      ...u,
      online: onlineUsers.has(u.id),
    }));

    res.status(200).json({
      meta,
      users: usersWithStatus,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* GET OWNERS */
export const getAllOwners = async (req: Request, res: Response) => {
  const brokerId = req.user?.id;
  if (!brokerId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = OwnersQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const { search, sortBy, order, page, limit } = parsed.data;

  const where: Prisma.UserWhereInput = {
    role: "OWNER",
    ownerProfile: { verificationStatus: "VERIFIED" },
    ...(search
      ? {
          OR: [{ fullName: { contains: search, mode: "insensitive" } }, { company: { name: { contains: search, mode: "insensitive" } } }],
        }
      : {}),
  };

  try {
    const [owners, totalOwners] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: order },
        select: {
          id: true,
          fullName: true,
          avatar: true,
          company: {
            select: {
              name: true,
              legalName: true,
              logo: true,
              city: true,
              country: true,
            },
          },
          ownerProfile: {
            select: {
              verificationStatus: true,
            },
          },

          ownerRequestsReceived: {
            where: {
              brokerId,
            },
            select: {
              id: true,
              status: true,
              createdAt: true,
              updatedAt: true,
            },
            take: 1,
          },
        },
      }),

      prisma.user.count({ where }),
    ]);

    const meta = buildPageMeta(totalOwners, page, limit);

    res.status(200).json({ meta, owners });
  } catch (error) {
    console.error("Failed to fetch owners:", error);
    res.status(500).json({ message: "Could not load owners" });
  }
};

/* GET LAST FIVE CREATED PROFILE */
export const getLastFiveProfile = async (req: Request, res: Response) => {
  try {
    const data = await prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        email: true,
        isActive: true,
        subscription: true,
        avatar: true,
        lastLogin: true,
        createdAt: true,
      },

      orderBy: { createdAt: "desc" },
      take: 5,
    });

    res.status(200).json(data);
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
};

export const updateVerifyUserByAdmin = async (req: Request, res: Response) => {
  try {
    const adminId = req.user?.id;
    if (!adminId) return res.status(401).json({ message: "Unauthorized" });

    const parsed = UpdateVerifyUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid data",
        errors: parsed.error.flatten().fieldErrors,
      });
    }

    const { userId, verificationStatus } = parsed.data;

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        fullName: true,
        email: true,
      },
    });

    if (!target) return res.status(404).json({ message: "User not found" });

    if (target.role !== Role.BROKER && target.role !== Role.OWNER) {
      return res.status(400).json({ message: "Only Broker or Owner accounts can be verified" });
    }

    const data = {
      verificationStatus,
      verifiedAt: verificationStatus === "VERIFIED" ? new Date() : null,
    };

    const result =
      target.role === Role.BROKER
        ? await prisma.brokerProfile.updateMany({ where: { userId, verificationStatus: "PENDING" }, data })
        : await prisma.ownerProfile.updateMany({ where: { userId, verificationStatus: "PENDING" }, data });

    if (result.count === 0) {
      return res.status(409).json({ message: "Profile not found or already reviewed" });
    }

    res.status(200).json({ userId, verificationStatus });

    // Notify the user of the outcome — adjust to however Notification is modeled
    sendUserNotification(userId, verificationStatusDefaultBody(verificationStatus), "INFO")
      .then(() => emitToRoom(rooms.user(userId), "account:verified", { verificationStatus }))
      .catch((err) => logger.error({ err }, "Verification notify failed"));
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Could not update verification status" });
  }
};

export const getSingleUserProfile = async (req: Request, res: Response) => {
  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid user id" });
  try {
    const user = await prisma.user.findUnique({
      where: { id: params.data.id },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        avatar: true,
        city: true,
        country: true,
        address: true,
        zipCode: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
        company: {
          select: { id: true, name: true, legalName: true, vat: true, logo: true, city: true, country: true },
        },
        brokerProfile: { select: { verificationStatus: true, verifiedAt: true } },
        ownerProfile: { select: { verificationStatus: true, verifiedAt: true } },
      },
    });
    if (!user) return res.status(404).json({ message: "User not found" });

    res.status(200).json(user);
  } catch (error) {
    console.error("Failed to fetch user profile:", error);
    res.status(500).json({ message: "Could not load user" });
  }
};

/* GET VERIFIED BROKER LIST OF OWNER */
export const getVerifiedBrokerList = async (req: Request, res: Response) => {
  const ownerId = req.user?.userId;
  if (!ownerId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = BrokersQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }
  const { search, sortBy, order, page, limit } = parsed.data;

  const where: Prisma.UserWhereInput = {
    role: "BROKER",
    brokerProfile: { verificationStatus: "VERIFIED" },
    ...(search
      ? {
          OR: [{ fullName: { contains: search, mode: "insensitive" } }, { company: { name: { contains: search, mode: "insensitive" } } }],
        }
      : {}),
  };

  try {
    const [brokers, totalBrokers] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        orderBy: [{ [sortBy]: order }, { id: "asc" }],
        take: limit,
        select: {
          id: true,
          fullName: true,

          company: {
            select: {
              name: true,
              legalName: true,
              logo: true,
              city: true,
              country: true,
            },
          },
          brokerProfile: {
            select: {
              verificationStatus: true,
            },
          },
          brokerRequestsSent: {
            where: { ownerId },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              status: true,
              ownerId: true,
            },
          },
        },
      }),

      prisma.user.count({ where }),
    ]);

    const meta = buildPageMeta(totalBrokers, page, limit);

    res.status(200).json({ meta, brokers });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

const verificationMessages: Record<VerificationStatus, string> = {
  PENDING: "Your verification status has changed.",
  VERIFIED: "Your account has been verified. You now have full access.",
  REJECTED: "Your verification was rejected. Please review and resubmit.",
  SUSPENDED: "Please provide additional documents to continue verification.",
};

export const verificationStatusDefaultBody = (status: VerificationStatus): string => verificationMessages[status];

import prisma from "../prismaClient";
import { Request, Response } from "express";
import { ListingStatus, NotificationType, Prisma } from "@prisma/client";

import { getIO } from "../services/socket.service";
import { uploadMultipleFiles, uploadSingleFile } from "../services/cloundinary.service";

import cloudinary from "../config/cloudinary";

import { dashboardShipWhere, shipFilters } from "../utils/shipFilters";
import { sendEmail } from "../utils/sendMail";
import { buildPageMeta } from "../utils/pagination";
import { formatDate } from "../helpers/date.helpers";

import { sendAdminNotification, sendUserNotification } from "./notificationController";

import { CreateShipSchema, EditShipSchema, idParamsSchema, PublishBodySchema, ReviewBodySchema } from "../schemas/ship.schema";
import { DashboardShipFilterSchema, ShipFilterSchema } from "../schemas/shipFilter.schema";
import { PaginationSchema } from "../schemas/pagination.schema";
import { emitToRoom } from "../socket/emit";
import { rooms } from "../socket/rooms";

/* 
LIMIT CREATE SHIP FOR USERS DEPEND OF SUBSCRIPTION
Authenticate and subcribed user can create ship
Limitations:  STANDARD 1 pre Year
              PREMIUM 10 per Year
*/
export const SUBSCRIPTION_LIMITS = {
  STARTER: { shipsPerYear: 0 },
  STANDARD: { shipsPerYear: 20 },
  PREMIUM: { shipsPerYear: 10 },
} as const;

/* export const canUserCreateShip = async (
  userId: string,
): Promise<{ allowed: boolean; reason?: string; shipsUsed: number; shipLimit: number }> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, subscription: true },
  });

  if (!user) throw new Error("User not found");
  // Admins bypass all limits
  if (user.role === "ADMIN") {
    return { allowed: true, shipsUsed: 0, shipLimit: Infinity };
  }
  const limit = SUBSCRIPTION_LIMITS[user.subscription].shipsPerYear;

  if (limit === 0) {
    return { allowed: false, reason: "Upgrade your plan to create ships.", shipsUsed: 0, shipLimit: 0 };
  }
  // Count posts created in the current calendar year
  const startOfYear = new Date(new Date().getFullYear(), 0, 1);

  const shipsThisYear = await prisma.ship.count({
    where: {
      userId,
      createdAt: { gte: startOfYear },
    },
  });

  if (shipsThisYear >= limit) {
    return {
      allowed: false,
      reason: `You've reached your ${limit} ship/year limit for your plan.`,
      shipsUsed: shipsThisYear,
      shipLimit: limit,
    };
  }

  return { allowed: true, shipsUsed: shipsThisYear, shipLimit: limit };
}; */

/* 
CREATE SHIP 
Authenticate user can create ship
*/
export const createShip = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = CreateShipSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid ship data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }
  const data = parsed.data;

  const files = req.files as { mainImage?: Express.Multer.File[]; images?: Express.Multer.File[] };
  const mainImageFile = files?.mainImage?.[0];
  if (!mainImageFile) return res.status(400).json({ message: "Main image is required" });

  let imagesMeta: { alt?: string }[] = [];
  try {
    imagesMeta = JSON.parse(req.body.imagesMeta || "[]");
  } catch {
    imagesMeta = [];
  }

  const uploadedIds: string[] = [];

  try {
    const existing = await prisma.ship.findUnique({ where: { slug: req.body.slug }, select: { id: true } });
    if (existing) {
      return res.status(409).json({
        message: "A ship with this slug already exists",
      });
    }

    // Upload images
    const main = await uploadSingleFile(mainImageFile.buffer, "ship/mainImage");
    uploadedIds.push(main.publicId);

    const extraFiles = files.images ?? [];
    const settled = await Promise.allSettled(extraFiles.map((f) => uploadSingleFile(f.buffer, "ship/images")));
    const extra: { url: string; publicId: string; alt: string }[] = [];
    settled.forEach((s, i) => {
      if (s.status === "fulfilled") {
        uploadedIds.push(s.value.publicId);
        extra.push({
          url: s.value.url,
          publicId: s.value.publicId,
          alt: (imagesMeta[i]?.alt ?? "").slice(0, 150),
        });
      }
    });
    if (extra.length !== extraFiles.length) throw new Error("Image upload failed");

    const ship = await prisma.ship.create({
      data: {
        ...data,
        mainImage: main.url,
        mainImagePublicId: main.publicId,
        mainImageAlt: (req.body.mainImageAlt ?? "").toString().slice(0, 150),
        images: { create: extra },
        listedById: userId,
        ownerId: userId,
        isPublished: false,
        listingStatus: "PENDING",
      },
    });

    uploadedIds.length = 0;

    res.status(201).json(ship);

    /* Send email to admin */
    const admin = await prisma.user.findFirst({
      where: { role: "ADMIN" },
      select: {
        id: true,
        email: true,
      },
    });

    const fullName = req.user?.fullName;
    const shipLink = `${process.env.FRONTEND_URL}/vessels/${ship?.id}`;
    const emailData = {
      shipTitle: ship.shipName,
      shipIMO: ship.imo,
      createdAt: formatDate(ship.createdAt.toISOString()),
      fullName: fullName,
      reviewUrl: shipLink,
    };
    const emailToSend = admin?.email ?? "";

    /* Add notification */
    if (req.user!.role !== "ADMIN" && admin) {
      //send notification to admin
      await sendAdminNotification(`New ship created: ${ship.shipName}`, NotificationType.INFO);

      //Send email to admin
      await sendEmail(emailToSend, "New Ship Pending Approval", "ship-notification-email", emailData);
    }
  } catch (error) {
    await Promise.allSettled(uploadedIds.map((id) => cloudinary.uploader.destroy(id)));

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: "Ship with this slug or IMO already exists" });
    }
    console.error("Failed to create ship:", error);
    res.status(500).json({ message: "Could not create ship" });
  }
};

/* 
GET PUBLISHED SHIPS 
It is public route. Get all published ships with pagination, sort, filters

*/
export const getAllPublishedShips = async (req: Request, res: Response) => {
  const parsed = ShipFilterSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const filters = parsed.data;

  const where: Prisma.ShipWhereInput = {
    ...shipFilters(filters),
    isPublished: true,
    listingStatus: "VERIFIED",
  };

  try {
    const [ships, totalShips] = await Promise.all([
      prisma.ship.findMany({
        where,
        orderBy: [{ [filters.sortBy]: filters.order }, { id: "asc" }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,

        select: {
          id: true,
          shipName: true,
          slug: true,
          imo: true,
          typeId: true,
          shipType: {
            select: {
              name: true,
            },
          },
          buildYear: true,
          price: true,
          mainEngine: true,
          lengthOverall: true,
          beam: true,

          draft: true,
          cargoCapacity: true,
          buildCountry: true,

          description: true,
          mainImage: true,
          mainImageAlt: true,
          images: true,
          clicks: true,
          createdAt: true,
        },
      }),
      prisma.ship.count({ where }),
    ]);

    const meta = buildPageMeta(totalShips, filters.page, filters.limit);

    res.status(200).json({
      meta,
      data: ships,
    });
  } catch (error) {
    console.error("Failed to fetch published ships:", error);
    res.status(500).json({ message: "Could not load ships" });
  }
};

/* 
PUBLISH SHIPS ADMIN ONLY
*/
export const updatePublishedShip = async (req: Request, res: Response) => {
  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid ship id" });

  const body = PublishBodySchema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({
      message: "Invalid data",
      errors: body.error.flatten().fieldErrors,
    });
  }

  const { id } = params.data;
  const { isPublished } = body.data;

  try {
    const result = await prisma.ship.updateMany({
      where: { id, isPublished: !isPublished, ...(isPublished ? { listingStatus: "VERIFIED" } : {}) },
      data: { isPublished },
    });

    if (result.count === 0) {
      return res.status(409).json({ message: "Ship not found, not verified, or already in that state" });
    }

    res.status(200).json({ id, isPublished });

    const ship = await prisma.ship.findUnique({
      where: { id },
      select: { id: true, shipName: true, listedById: true },
    });
    if (!ship?.listedById) return;

    if (isPublished) {
      await sendUserNotification(ship.listedById, `Your "${ship.shipName}" are published live!`, "INFO");

      // Notify the ship author in realtime
      const io = getIO();
      const payload = {
        shipId: ship.id,
        shipName: ship.shipName,
      };
      io.to(`user:${ship.listedById}`).emit("ship:published", payload);
    }
  } catch (error) {
    console.error("Failed to update ship publish state:", error);
    res.status(500).json({ message: "Could not update ship" });
  }
};

/* 
GET ALL SHIPS 
Get all ships from admin published or not published. Users can see only their own ships 
*/
export const getDashboardShips = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const role = req.user?.role;
  if (!userId || !role) return res.status(401).json({ message: "Unauthorized" });

  const parsed = DashboardShipFilterSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }
  const filters = parsed.data;

  let scope: Prisma.ShipWhereInput = {};
  if (role === "BROKER") scope = { listedById: userId };
  else if (role === "OWNER") scope = { ownerId: userId };
  else if (role !== "ADMIN") return res.status(403).json({ message: "Forbidden" });

  const where: Prisma.ShipWhereInput = { AND: [dashboardShipWhere(filters), scope] };

  try {
    const [ships, total] = await Promise.all([
      prisma.ship.findMany({
        where,
        orderBy: [{ [filters.sortBy]: filters.order }, { id: "asc" }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        include: {
          shipType: { select: { name: true } },
          listedBy: { select: { fullName: true } },
        },
      }),
      prisma.ship.count({ where }),
    ]);

    res.status(200).json({ ships, meta: buildPageMeta(total, filters.page, filters.limit) });
  } catch (error) {
    console.error("Failed to fetch dashboard ships:", error);
    res.status(500).json({ message: "Could not load ships" });
  }
};

/* GET SINGLE SHIP BY ID DASHBOARD ONLY */
export const getShip = async (req: Request<{ id: string }>, res: Response): Promise<any> => {
  const { id } = req.params;
  if (!id) return res.status(404).json({ message: "Ship id are not found!" });
  try {
    const ship = await prisma.ship.findUnique({
      where: { id },
      include: {
        shipType: {
          select: {
            name: true,
          },
        },
        images: {
          select: {
            id: true,
            url: true,
            alt: true,
            publicId: true,
          },
        },
      },
    });

    if (!ship) {
      return res.status(404).json({ message: "Ship not found" });
    }

    return res.status(200).json(ship);
  } catch (error) {
    return res.status(500).json({ message: "Internal server error" });
  }
};

/* GET PUBLISHED SINGLE SHIP BY ID AND UPDATE CLICKS */
export const getPublishedShip = async (req: Request<{ slug: string }>, res: Response) => {
  const { slug } = req.params;
  if (!slug) {
    res.status(404).json({ message: "Ship slug are not found!" });
    return;
  }
  try {
    const ship = await prisma.ship.findUnique({
      where: { slug, isPublished: true },
      include: {
        shipType: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!ship) {
      res.status(404).json({ message: "Ship not found" });
      return;
    }

    await prisma.ship.update({
      where: { slug, isPublished: true },
      data: {
        clicks: {
          increment: 1,
        },
      },
    });

    res.status(200).json(ship);
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
};

/* 
UPDATE SHIPS BY ID 
Admin can update all ship, but users can only update their own ships
*/
export const updateShip = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid ship id" });
  const id = params.data.id;

  let meta;
  try {
    meta = {
      deleteImageIds: JSON.parse(req.body.deleteImageIds || "[]"),
      imagesMeta: JSON.parse(req.body.imagesMeta || "[]"),
      existingImagesMeta: JSON.parse(req.body.existingImagesMeta || "[]"),
    };
  } catch {
    return res.status(400).json({ message: "Invalid JSON field" });
  }

  const parsed = EditShipSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid ship data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const isAdmin = req.user?.role === "ADMIN";
  const uploadedIds: string[] = [];

  try {
    const ship = await prisma.ship.findFirst({
      where: { id, ...(isAdmin ? {} : { OR: [{ ownerId: userId }, { listedById: userId }] }) },
      include: { images: true },
    });
    if (!ship) return res.status(404).json({ message: "Ship not found" });

    const files = req.files as { mainImage?: Express.Multer.File[]; images?: Express.Multer.File[] } | undefined;

    // 1. upload new images
    let newMain: { url: string; publicId: string } | null = null;
    if (files?.mainImage?.[0]) {
      newMain = await uploadSingleFile(files.mainImage[0].buffer, "ship/mainImage");
      uploadedIds.push(newMain.publicId);
    }
    const uploaded = files?.images?.length ? await uploadMultipleFiles(files.images, "ship/images") : [];
    uploaded.forEach((u) => uploadedIds.push(u.publicId));

    const toDelete = ship.images.filter((i) => meta.deleteImageIds.includes(i.id));

    // 2. change in database
    const updated = await prisma.$transaction(async (tx) => {
      if (toDelete.length) {
        await tx.shipImages.deleteMany({ where: { id: { in: toDelete.map((i) => i.id) }, shipId: id } });
      }
      for (const m of meta.existingImagesMeta) {
        await tx.shipImages.updateMany({ where: { id: m.id, shipId: id }, data: { alt: m.alt ?? "" } });
      }
      return tx.ship.update({
        where: { id },
        data: {
          ...parsed.data,
          ...(newMain && { mainImage: newMain.url, mainImagePublicId: newMain.publicId }),
          images: {
            create: uploaded.map((u, i) => ({
              url: u.url,
              publicId: u.publicId,
              alt: String(meta.imagesMeta[i]?.alt ?? "").slice(0, 150),
            })),
          },
        },
      });
    });
    uploadedIds.length = 0;

    // 3. old images
    const oldIds = [...(newMain && ship.mainImagePublicId ? [ship.mainImagePublicId] : []), ...toDelete.map((i) => i.publicId)].filter(
      (p): p is string => Boolean(p),
    );
    Promise.allSettled(oldIds.map((p) => cloudinary.uploader.destroy(p)));

    return res.status(200).json({
      message: "Ship updated successfully",
      data: updated,
    });
  } catch (error) {
    await Promise.allSettled(uploadedIds.map((p) => cloudinary.uploader.destroy(p)));
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") return res.status(409).json({ message: "Slug or IMO already exists" });
      if (error.code === "P2003") return res.status(400).json({ message: "Ship type not found" });
    }
    console.error("Failed to update ship:", error);
    res.status(500).json({ message: "Could not update ship" });
  }
};

/* 
DELETE SHIP BY ID 
Admin can delete all ship, but users can only delete their own ships
*/
export const deleteShip = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid ship id" });
  const id = params.data.id;

  const isAdmin = req.user?.role === "ADMIN";

  try {
    const ship = await prisma.ship.findFirst({
      where: { id, ...(isAdmin ? {} : { OR: [{ ownerId: userId }, { listedById: userId }] }) },
      select: { mainImagePublicId: true, images: { select: { publicId: true } } },
    });
    if (!ship) return res.status(404).json({ message: "Ship not found" });

    const publicIds = [ship.mainImagePublicId, ...ship.images.map((i) => i.publicId)].filter((p): p is string => Boolean(p));

    // 1. delete in database
    await prisma.ship.delete({ where: { id } });

    // 2. delete in cloudinary
    Promise.allSettled(publicIds.map((p) => cloudinary.uploader.destroy(p))).then((results) =>
      results.forEach((r, i) => {
        if (r.status === "rejected") console.error(`Failed to delete asset ${publicIds[i]}`, r.reason);
      }),
    );

    res.status(204).send();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return res.status(409).json({ message: "Ship has related records and cannot be deleted" });
    }
    console.error("Failed to delete ship:", error);
    res.status(500).json({ message: "Could not delete ship" });
  }
};

/* 
COUNT PENDING SHIPS AWAITING APPROVEAL
Admin only
*/
const PENDING = { listingStatus: "PENDING" } as const;

export const pendingCountShips = async (req: Request, res: Response) => {
  const parsed = PaginationSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const { page, limit } = parsed.data;
  const where: Prisma.ShipWhereInput = PENDING;

  try {
    const [ships, total] = await Promise.all([
      prisma.ship.findMany({
        where,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          shipName: true,
          slug: true,
          imo: true,
          price: true,
          currency: true,
          mainImage: true,
          createdAt: true,
          listedBy: { select: { id: true, fullName: true } },
        },
      }),
      prisma.ship.count({ where }),
    ]);

    res.status(200).json({ ships, meta: buildPageMeta(total, page, limit) });
  } catch (error) {
    console.error("Failed to fetch pending ships:", error);
    res.status(500).json({ message: "Could not load pending ships" });
  }
};

/* 
REVIEW NEW SHIP BY ADMIN. CAN BE REJECT OR VERIFED
Admin only
*/
export const reviewApprovalShip = async (req: Request, res: Response) => {
  const adminId = req.user?.userId;
  if (!adminId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse({ id: req.params.shipId });
  if (!params.success) return res.status(400).json({ message: "Invalid ship id" });

  const body = ReviewBodySchema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({
      message: "Invalid review data",
      errors: body.error.flatten().fieldErrors,
    });
  }

  const shipId = params.data.id;
  const review = body.data;
  const approved = review.status === "VERIFIED";

  try {
    const result = await prisma.ship.updateMany({
      where: { id: shipId, listingStatus: ListingStatus.PENDING },
      data: {
        listingStatus: review.status,
        verifiedAt: approved ? new Date() : null,
        verifiedBy: approved ? adminId : null,
        rejectionReason: approved ? null : review.rejectionReason,
      },
    });

    if (result.count === 0) {
      return res.status(409).json({ message: "Vessel not found or already reviewed" });
    }

    res.status(200).json({ id: shipId, listingStatus: review.status });

    notifyShipReviewed(shipId, approved, approved ? null : review.rejectionReason).catch((err) =>
      console.error({ err }, "Ship review notify failed"),
    );
  } catch (error) {
    res.status(500).json({ message: "Could not review vessel" });
  }
};

/* 
MIN AND MAX SHIPS PRICE
Calculate min and max price overole. 
*/
export const getPriceBounds = async (_req: Request, res: Response) => {
  try {
    const { _min, _max } = await prisma.ship.aggregate({
      _min: { price: true, dwt: true, lengthOverall: true, beam: true },
      _max: { price: true, dwt: true, lengthOverall: true, beam: true },
    });

    const pair = (k: "price" | "dwt" | "lengthOverall" | "beam") => ({
      min: _min[k] ?? null,
      max: _max[k] ?? null,
    });

    res.json({ price: pair("price"), beam: pair("beam"), length: pair("lengthOverall"), dwt: pair("dwt") });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* Notify user when vessels approved by admin */
const notifyShipReviewed = async (shipId: string, approved: boolean, rejectionReason: string | null) => {
  const ship = await prisma.ship.findUnique({
    where: { id: shipId },
    select: { id: true, shipName: true, listedById: true },
  });
  if (!ship?.listedById) return;

  const message = approved
    ? `Your vessel "${ship.shipName}" has been approved.`
    : `Your vessel "${ship.shipName}" was rejected: ${rejectionReason}`;

  await sendUserNotification(ship.listedById, message, "INFO");

  // opcionalno: da klijent osvježi listu brodova bez reloada
  emitToRoom(rooms.user(ship.listedById), "ship:reviewed", {
    shipId: ship.id,
    listingStatus: approved ? "VERIFIED" : "REJECTED",
  });
};

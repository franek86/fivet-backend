import { NextFunction, Request, Response } from "express";
import { ListingStatus } from "@prisma/client";

import prisma from "../prismaClient";
import { AuthError, ConflictError, NotFoundError, ValidationError } from "../helpers/error.helpers";
import { buildPageMeta } from "../utils/pagination";
import { createFavoriteSchema, listFavoritesQuerySchema } from "../schemas/favorite.schema";

const shipSelect = {
  id: true,
  shipName: true,
  slug: true,
  mainImage: true,
  mainImageAlt: true,
  price: true,
  currency: true,
  buildYear: true,
  listingStatus: true,
  isPublished: true,
  shipType: {
    select: {
      id: true,
      name: true,
    },
  },
};

export const createFavorite = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw new AuthError();

    const parsed = createFavoriteSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError("Invalid favorite data", parsed.error.flatten().fieldErrors);
    }

    const { shipId } = parsed.data;

    const ship = await prisma.ship.findFirst({
      where: {
        id: shipId,
        isPublished: true,
        listingStatus: ListingStatus.VERIFIED,
      },
      select: { id: true },
    });

    if (!ship) throw new NotFoundError("Published ship not found");

    const existingFavorite = await prisma.favorite.findUnique({
      where: {
        userId_shipId: { userId, shipId },
      },
      select: { id: true },
    });

    if (existingFavorite) throw new ConflictError("Ship is already in favorites");

    const favorite = await prisma.favorite.create({
      data: { userId, shipId },
      select: {
        id: true,
        shipId: true,
        createdAt: true,
      },
    });

    res.status(201).json({ success: true, data: favorite });
  } catch (error) {
    next(error);
  }
};

export const getMyFavorites = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw new AuthError();

    const parsed = listFavoritesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten().fieldErrors);
    }

    const { page, limit, order } = parsed.data;
    const skip = (page - 1) * limit;

    const [favorites, total] = await Promise.all([
      prisma.favorite.findMany({
        where: { userId },
        select: {
          id: true,
          shipId: true,
          createdAt: true,
          ship: { select: shipSelect },
        },
        orderBy: { createdAt: order },
        skip,
        take: limit,
      }),
      prisma.favorite.count({ where: { userId } }),
    ]);

    res.status(200).json({
      success: true,
      data: favorites,
      meta: buildPageMeta(total, page, limit),
    });
  } catch (error) {
    next(error);
  }
};

/* 
ONLY ADMIN CAN CREATE, DELETE AND UPDATE SHIP TYPE
Verify Admin with authAdmin middleware in route
*/
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../prismaClient";

import { buildPageMeta } from "../utils/pagination";
import { CreateShipTypeSchema, idParamsSchema, ShipTypeFilterSchema, UpdateShipTypeSchema } from "../schemas/shipType.schema";

/* CREATE SHIP TYPE BY ADMIN 
  Only admin can create ship type
*/
export const createShipType = async (req: Request, res: Response) => {
  const parsed = CreateShipTypeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid ship type data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const shipType = await prisma.shipType.create({
      data: parsed.data,
    });

    res.status(201).json({
      message: "Ship type added successfully!",
      data: shipType,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: "Ship type already exists" });
    }
    console.error("Failed to create ship type:", error);
    res.status(500).json({ message: "Could not create ship type" });
  }
};

/* UPDATE SHIP TYPE BY ADMIN 
  Only admin can edit ship type
*/
export const updateShipType = async (req: Request, res: Response) => {
  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid ship type id" });

  const parsed = UpdateShipTypeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid ship type data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const shipType = await prisma.shipType.update({
      where: { id: params.data.id },
      data: parsed.data,
    });
    res.status(200).json(shipType);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") return res.status(404).json({ message: "Ship type not found" });
      if (error.code === "P2002") return res.status(409).json({ message: "Ship type already exists" });
    }
    console.error("Failed to update ship type:", error);
    res.status(500).json({ message: "Could not update ship type" });
  }
};

/* DELETE SHIP TYPE BY ID FOR ADMIN
  Only admin can delete ship type
*/
export const deleteShipType = async (req: Request, res: Response) => {
  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid ship type id" });

  try {
    await prisma.shipType.delete({ where: { id: params.data.id } });
    res.status(204).send();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") return res.status(404).json({ message: "Ship type not found" });
      if (error.code === "P2003") return res.status(409).json({ message: "Ship type is in use by existing ships" });
    }
    console.error("Failed to delete ship type:", error);
    res.status(500).json({ message: "Could not delete ship type" });
  }
};

/* GET SHIP TYPE WITH PAGINATION AND SORT
  Public route
*/
export const getShipType = async (req: Request, res: Response): Promise<void> => {
  const result = ShipTypeFilterSchema.safeParse(req.query);

  if (!result.success) {
    res.status(400).json({
      message: "Invalid filters",
      errors: result.error.flatten(),
    });

    return;
  }

  const filters = result.data;

  const whereCondition: Prisma.ShipTypeWhereInput = {};
  const skip = (filters.page - 1) * filters.limit;

  if (filters.search && typeof filters.search === "string" && filters.search.trim().length > 0) {
    whereCondition.OR = [
      {
        name: {
          contains: filters.search.trim(),
          mode: "insensitive",
        },
      },
      {
        description: { contains: filters.search.trim(), mode: "insensitive" },
      },
    ];
  }

  try {
    const shipType = await prisma.shipType.findMany({
      where: whereCondition,
      skip,
      take: filters.limit,
      orderBy: { [filters.sortBy]: filters.order },
    });

    const total = await prisma.shipType.count();

    const meta = buildPageMeta(total, filters.page, filters.limit);

    res.status(200).json({
      meta,
      data: shipType,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* GET ALL SHIP TYPE
  Public route
*/
export const getAllShipType = async (req: Request, res: Response): Promise<void> => {
  try {
    const shipType = await prisma.shipType.findMany({
      orderBy: { name: "desc" },
    });
    res.status(200).json(shipType);
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
};

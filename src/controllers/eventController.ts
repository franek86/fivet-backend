import { Request, Response } from "express";
import { CreateEventSchema, EditEventSchema, FilterEventSchema, RecentEventsQuerySchema } from "../schemas/event.schema";
import prisma from "../prismaClient";

import { Prisma } from "@prisma/client";

import { idParamsSchema } from "../schemas/addressBook.schema";

/*  CREATE EVENT AUTH USER */
export const createEvent = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = CreateEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid event data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const event = await prisma.event.create({ data: { ...parsed.data, userId } });
    res.status(201).json(event);
  } catch (error) {
    console.error("Failed to create event:", error);
    res.status(500).json({ message: "Could not create event" });
  }
};

/* GET ALL EVENTS WITH PAGINATION AND FILTER */
export const getAllEvents = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(404).json({ message: "User could not found" });

  const parsed = FilterEventSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid filters", errors: parsed.error.flatten().fieldErrors });
  }

  const { pageNumber, pageSize, status, priority, startDate, endDate, search } = parsed.data;

  const where: Prisma.EventWhereInput = {
    userId,
    ...(status && { status }),
    ...(priority && { priority }),
    ...(startDate && { end: { gte: startDate } }),
    ...(endDate && { start: { lte: endDate } }),
    ...(search && {
      OR: [{ title: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }],
    }),
  };

  try {
    const [events, total] = await Promise.all([
      prisma.event.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (pageNumber - 1) * pageSize,
        take: pageSize,
      }),
      prisma.event.count({ where }),
    ]);

    res.status(200).json({
      events,
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    console.error("Failed to fetch events:", error);
    res.status(500).json({ message: "Could not load events" });
  }
};

/* SINGLE EVENT */
export const getSingleEvent = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.id);
  if (!params.success) return res.status(400).json({ message: "Invalid event id" });

  try {
    const event = await prisma.event.findUnique({ where: { id: params.data.id, userId } });
    if (!event) return res.status(404).json({ message: "Event not found" });

    res.status(200).json(event);
  } catch (error) {
    console.error("Failed to fetch event:", error);
    res.status(500).json({ message: "Could not load event" });
  }
};

/* UPDATE EVENT BY ID */
export const updateEventById = async (req: Request<{ id: string }>, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid event id" });

  const parsed = EditEventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid event data", errors: parsed.error.flatten().fieldErrors });
    return;
  }

  try {
    const result = await prisma.event.updateMany({
      where: { id: params.data.id, userId },
      data: parsed.data,
    });

    if (result.count === 0) return res.status(404).json({ message: "Event not found" });

    const event = await prisma.event.findFirst({
      where: { id: params.data.id, userId },
    });

    res.status(200).json(event);
  } catch (error) {
    console.error("Failed to update event:", error);
    res.status(500).json({ message: "Could not update event" });
  }
};

/* DELETE EVENT BY ID  */
export const deleteEvent = async (req: Request<{ id: string }>, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid event id" });

  try {
    const result = await prisma.event.deleteMany({
      where: { id: params.data.id, userId },
    });
    if (result.count === 0) return res.status(404).json({ message: "Event not found" });

    res.status(204).send();
  } catch (error) {
    console.error("Failed to delete event:", error);
    res.status(500).json({ message: "Could not delete event" });
  }
};

/* CREATE LAST FIVE EVENETS AND FILTER BY DATE WHERE ID = USER ID */
export const recentEvents = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = RecentEventsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const { startDate, endDate } = parsed.data;

  const where: Prisma.EventWhereInput = {
    userId, // bezuvjetno
    ...(startDate && { end: { gte: startDate } }),
    ...(endDate && { start: { lte: endDate } }),
  };

  try {
    const events = await prisma.event.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 7,
    });

    res.status(200).json(events);
  } catch (error) {
    console.error("Failed to get recent events:", error);
    res.status(500).json({ message: "Could not get recent events" });
  }
};

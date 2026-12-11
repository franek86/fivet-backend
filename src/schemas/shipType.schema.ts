import { z } from "zod";

export const idParamsSchema = z.object({
  id: z.string().uuid(),
});

/* SHIP TYPE FILTER SCHEMA */

export const ShipTypeFilterSchema = z.object({
  search: z.string().trim().optional(),
  sortBy: z.enum(["name", "createdAt"]).default("createdAt"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export const CreateShipTypeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(500).optional(),
});

export const UpdateShipTypeSchema = CreateShipTypeSchema.partial().refine((d) => Object.keys(d).length > 0, {
  message: "No fields to update",
});

export type ShipTypeFilterType = z.infer<typeof ShipTypeFilterSchema>;

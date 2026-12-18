import { z } from "zod";

export const createFavoriteSchema = z.object({
  shipId: z.string().uuid("Invalid ship ID"),
});

export const listFavoritesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type CreateFavoriteInput = z.infer<typeof createFavoriteSchema>;
export type ListFavoritesQuery = z.infer<typeof listFavoritesQuerySchema>;

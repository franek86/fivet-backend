import { z } from "zod";

const optionalNumber = z.coerce.number().min(0).optional();

export const ShipFilterSchema = z.object({
  search: z.string().trim().optional(),
  shipType: z
    .string()
    .optional()
    .transform((value) =>
      value
        ? value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
        : [],
    ),
  isPublished: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),

  minPrice: optionalNumber,
  maxPrice: optionalNumber,
  minBeam: optionalNumber,
  maxBeam: optionalNumber,
  minDwt: optionalNumber,
  maxDwt: optionalNumber,
  minLengthOverall: optionalNumber,
  maxLengthOverall: optionalNumber,

  sortBy: z.enum(["createdAt", "price", "shipName"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
});

export type ShipFilters = z.infer<typeof ShipFilterSchema>;

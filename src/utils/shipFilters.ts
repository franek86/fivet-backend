import { ShipFilters } from "../schemas/shipFilter.schema";
import { Prisma } from "@prisma/client";

const rangeWhere = (min?: number, max?: number) =>
  min !== undefined || max !== undefined
    ? {
        ...(min !== undefined && { gte: min }),
        ...(max !== undefined && { lte: max }),
      }
    : undefined;

export const shipFilters = (filters: ShipFilters) => {
  const { shipType, search, isPublished, minPrice, maxPrice, minBeam, maxBeam, minDwt, maxDwt, minLengthOverall, maxLengthOverall } =
    filters;

  const where: Prisma.ShipWhereInput = {};

  if (search) {
    const trimmed = search.trim();

    if (trimmed.length > 0) {
      const orConditions: Prisma.ShipWhereInput[] = [
        {
          shipName: {
            contains: trimmed,
            mode: "insensitive",
          },
        },
      ];

      const imo = Number(trimmed);

      if (!Number.isNaN(imo)) {
        orConditions.push({
          imo,
        });
      }

      where.OR = orConditions;
    }
  }

  // Is published
  if (isPublished !== undefined) {
    where.isPublished = isPublished;
  }

  // Price
  const price = rangeWhere(minPrice, maxPrice);
  if (price) where.price = price;

  //Beam
  const beam = rangeWhere(minBeam, maxBeam);
  if (beam) where.beam = beam;

  //DWT
  const dwt = rangeWhere(minDwt, maxDwt);
  if (dwt) where.dwt = dwt;

  //Lenght Overall
  const lengthOverall = rangeWhere(minLengthOverall, maxLengthOverall);
  if (lengthOverall) where.lengthOverall = lengthOverall;

  // Ship type
  if (shipType.length > 0) {
    where.shipType = {
      name: { in: shipType },
    };
  }

  return where;
};

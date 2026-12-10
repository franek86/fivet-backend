import { DashboardShipFilters, ShipFilters } from "../schemas/shipFilter.schema";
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
    const orConditions: Prisma.ShipWhereInput[] = [{ shipName: { contains: search, mode: "insensitive" } }];
    if (/^\d{7}$/.test(search)) orConditions.push({ imo: Number(search) });
    where.OR = orConditions;
  }
  // Is published
  if (isPublished !== undefined) {
    where.isPublished = isPublished;
  }

  const price = rangeWhere(minPrice, maxPrice);
  if (price) where.price = price;

  const beam = rangeWhere(minBeam, maxBeam);
  if (beam) where.beam = beam;

  const dwt = rangeWhere(minDwt, maxDwt);
  if (dwt) where.dwt = dwt;

  const lengthOverall = rangeWhere(minLengthOverall, maxLengthOverall);
  if (lengthOverall) where.lengthOverall = lengthOverall;

  if (shipType?.length) where.shipType = { name: { in: shipType } };

  return where;
};

export const dashboardShipWhere = (f: DashboardShipFilters): Prisma.ShipWhereInput => ({
  ...shipFilters(f),
  ...(f.isPublished !== undefined ? { isPublished: f.isPublished } : {}),
});

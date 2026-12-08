import { Prisma } from "@prisma/client";
import { BlogFilters, DashboardBlogFilters, PublicFiltersInput } from "../schemas/blog.schema";

const baseFilters = (query: DashboardBlogFilters) => {
  const { categories, tags, dateFrom, dateTo, search } = query;

  return {
    ...(search && {
      OR: [
        { title: { contains: search, mode: "insensitive" as const } },
        { shortDescription: { contains: search, mode: "insensitive" as const } },
      ],
    }),
    ...(categories?.length && { category: { slug: { in: categories } } }),
    ...(tags?.length && { tags: { hasSome: tags } }),
    ...((dateFrom || dateTo) && {
      createdAt: {
        ...(dateFrom && { gte: dateFrom }),
        ...(dateTo && { lte: dateTo }),
      },
    }),
  };
};

export const blogFilters = (q: DashboardBlogFilters) => ({
  ...baseFilters(q),
  ...(q.status ? { status: q.status } : {}),
});

export const publicBlogFilters = (query: BlogFilters): Prisma.PostWhereInput => ({
  ...baseFilters(query),
  status: "PUBLISHED",
});

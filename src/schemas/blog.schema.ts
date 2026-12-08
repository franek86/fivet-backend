import { PostStatus } from "@prisma/client";
import z from "zod";

// multipart/form-data sending data as a string, we parsing to JSON
const stringArray = z.preprocess(
  (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v !== "string" || !v.trim()) return [];
    try {
      const parsed = JSON.parse(v);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
    return v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  },
  z.array(z.string().min(1)),
);

const csv = z
  .string()
  .transform((s) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string().max(50)).max(10))
  .optional();

const httpUrl = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), { message: "Only http(s) URLs are allowed" });

export const slugSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase letters, numbers, and hyphens");

export const PostStatusEnum = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);

export const PostGallerySchema = z.object({
  url: z.string().url(),
  alt: z.string().trim().optional(),
  publicId: z.string().optional(),
});

export const CreatePostSchema = z.object({
  title: z.string().trim().min(1).max(150),
  slug: slugSchema,
  subTitle: z.string().trim().max(200).nullish().optional(),
  shortDescription: z.string().trim().max(300).optional(),
  content: z.string().min(1).max(200_000),

  bannerImageAlt: z.string().trim().min(3).max(150).optional(),

  status: PostStatusEnum.default("DRAFT"),

  tags: stringArray.pipe(z.array(z.string().max(30)).max(15)).default([]),
  categoryId: z.string().trim().min(1),

  gallery: z.array(PostGallerySchema).max(10).default([]),

  publishedAt: z.coerce.date().optional(),

  metaTitle: z.string().trim().max(80).nullish().optional(),
  metaDescription: z.string().trim().max(200).nullish().optional(),
  metaKeywords: stringArray.pipe(z.array(z.string().max(40)).max(15)).default([]),

  ogImage: httpUrl.nullish(),
  canonicalUrl: httpUrl.nullish(),
});

export const UpdatePostSchema = CreatePostSchema.omit({ gallery: true })
  .partial()
  .extend({
    deleteImageIds: z.array(z.string()).optional(),
    existingImagesMeta: z
      .array(
        z.object({
          id: z.string(),
          alt: z.string().optional(),
        }),
      )
      .optional(),

    galleryMeta: z
      .array(
        z.object({
          alt: z.string().optional(),
        }),
      )
      .optional(),
  });

export const BlogFilterSchema = z.object({
  categories: csv,
  tags: csv,
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  status: z.nativeEnum(PostStatus).optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  sortBy: z.enum(["title", "createdAt", "updatedAt", "views"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export const DashboardBlogFilterSchema = BlogFilterSchema.extend({
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
});

export const PublicBlogFilterSchema = BlogFilterSchema;
export const SlugParamsSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
export const idParamsSchema = z.object({
  id: z.string().uuid(),
});

export type BlogFilters = z.infer<typeof BlogFilterSchema>;
export type DashboardBlogFilters = z.infer<typeof DashboardBlogFilterSchema>;
export type PublicFiltersInput = z.infer<typeof PublicBlogFilterSchema>;
export type CreatePostInput = z.infer<typeof CreatePostSchema>;
export type UpdatePostInput = z.infer<typeof UpdatePostSchema>;

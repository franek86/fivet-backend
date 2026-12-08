import { Request, Response } from "express";
import prisma from "../prismaClient";
import cloudinary from "../config/cloudinary";

import {
  CreatePostSchema,
  DashboardBlogFilterSchema,
  idParamsSchema,
  PublicBlogFilterSchema,
  SlugParamsSchema,
  UpdatePostSchema,
} from "../schemas/blog.schema";

import { uploadSingleFile } from "../services/cloundinary.service";
import { buildPageMeta } from "../utils/pagination";
import { blogFilters, publicBlogFilters } from "../utils/blogFilters";
import { Prisma } from "@prisma/client";

const parseJsonField = (value: unknown) => {
  if (typeof value !== "string") return value;

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

type BlogFliesType = {
  bannerImage?: Express.Multer.File[];
  gallery?: Express.Multer.File[];
};

/*
 * Create post - admin only
 */
export const createPost = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorize" });

  const parsed = CreatePostSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid post data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const data = parsed.data;
  const files = (req.files || {}) as BlogFliesType;
  const banner = files.bannerImage?.[0];
  const gallery = files.gallery || [];
  const uploadedIds: string[] = [];

  try {
    //Banner image
    let bannerImage: string | null = null;
    let bannerPublicId: string | null = null;

    if (banner) {
      const result = await uploadSingleFile(banner.buffer, "posts/bannerImage");
      uploadedIds.push(result.publicId);
      bannerImage = result.url;
      bannerPublicId = result.publicId;
    }

    const settled = await Promise.allSettled(gallery.map((img) => uploadSingleFile(img.buffer, "posts/blogGallery")));

    //Gallery images
    const galleryImages: { url: string; publicId: string }[] = [];
    /* const galleryImages = await Promise.all(
      gallery.map(async (image) => {
        const result = await uploadSingleFile(image.buffer, "posts/blogGallery");

        return {
          url: result.url,
          publicId: result.publicId,
        };
      }),
    ); */

    for (const s of settled) {
      if (s.status === "fulfilled") {
        uploadedIds.push(s.value.publicId);
        galleryImages.push({ url: s.value.url, publicId: s.value.publicId });
      }
    }
    if (galleryImages.length !== gallery.length) {
      throw new Error("Gallery upload failed");
    }

    const publishedAt = data.publishedAt ?? (data.status === "PUBLISHED" ? new Date() : null);

    const newPost = await prisma.post.create({
      data: {
        title: data.title,
        slug: data.slug,
        subTitle: data.subTitle,
        shortDescription: data.shortDescription,
        content: data.content,
        authorId: userId,

        bannerImage,
        bannerPublicId,
        bannerImageAlt: data.bannerImageAlt,

        status: data.status,
        publishedAt,

        tags: data.tags,

        metaTitle: data.metaTitle,
        metaDescription: data.metaDescription,
        metaKeywords: data.metaKeywords,
        canonicalUrl: data.canonicalUrl,

        categoryId: data.categoryId,

        gallery: {
          create: galleryImages.map((img, index) => ({
            ...img,
            alt: data.gallery?.[index]?.alt ?? null,
            order: index,
          })),
        },
      },
      include: {
        category: true,
        gallery: { select: { id: true, url: true, order: true } },
      },
    });

    res.status(201).json({ message: "Post successfully created", newPost });
  } catch (error) {
    await Promise.allSettled(uploadedIds.map((id) => cloudinary.uploader.destroy(id)));

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: "A post with this slug already exists" });
    }
    console.error("Failed to create post:", error);
    res.status(500).json({ message: "Could not create post" });
  }
};

/* get all blog lists */
export const getAllPosts = async (req: Request, res: Response) => {
  const result = DashboardBlogFilterSchema.safeParse(req.query);

  if (!result.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: result.error.flatten().fieldErrors,
    });
  }
  const filters = result.data;
  const where = blogFilters(filters);

  try {
    const [posts, totalPosts] = await Promise.all([
      prisma.post.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { [filters.sortBy]: filters.order },
        select: {
          id: true,
          title: true,
          slug: true,
          category: {
            select: {
              title: true,
            },
          },
          bannerImage: true,
          status: true,
          views: true,
          createdAt: true,
        },
      }),
      prisma.post.count({ where }),
    ]);

    const meta = buildPageMeta(totalPosts, filters.page, filters.limit);

    res.status(200).json({
      meta,
      blogs: posts,
    });
  } catch (error) {
    console.error("Failed to fetch posts:", error);
    res.status(500).json({ message: "Could not load posts" });
  }
};

/* get only published blogs */
export const getPublishedPosts = async (req: Request, res: Response) => {
  const parsed = PublicBlogFilterSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid query",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const filters = parsed.data;

  const where = publicBlogFilters(filters);

  try {
    const [posts, totalPosts] = await Promise.all([
      prisma.post.findMany({
        where,
        orderBy: [{ [filters.sortBy]: "desc" }, { id: "asc" }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        select: {
          id: true,
          title: true,
          slug: true,
          subTitle: true,
          shortDescription: true,
          bannerImage: true,
          bannerImageAlt: true,
          publishedAt: true,
          tags: true,
          category: { select: { title: true, slug: true } },
        },
      }),
      prisma.post.count({ where }),
    ]);

    const meta = buildPageMeta(totalPosts, filters.page, filters.limit);

    res.status(200).json({
      meta,
      data: posts,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/*
  GET SINGLE BLOG BY SLUG 
  PUBLIC
*/
export const getSinglePostBySlug = async (req: Request, res: Response) => {
  const params = SlugParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(404).json({ message: "Post not found" });

  try {
    const post = await prisma.post.findFirst({
      where: {
        slug: params.data.slug,
        status: "PUBLISHED",
        publishedAt: { lte: new Date() },
      },
      select: {
        id: true,
        title: true,
        slug: true,
        subTitle: true,
        shortDescription: true,
        content: true,
        bannerImage: true,
        bannerImageAlt: true,
        publishedAt: true,
        tags: true,
        metaTitle: true,
        metaDescription: true,
        ogImage: true,
        canonicalUrl: true,
        category: { select: { title: true, slug: true } },
        gallery: {
          select: { id: true, url: true, alt: true, order: true },
          orderBy: { order: "asc" },
        },
      },
    });

    if (!post) return res.status(404).json({ message: "Post not found" });
    res.status(200).json(post);
  } catch (error) {
    console.error("Failed to fetch post by slug:", error);
    res.status(500).json({ message: "Could not load post" });
  }
};

/*
  GET SINGLE BLOG BY SLUG 
  PROTECTED
*/
export const getSinglePostBySlugProtected = async (req: Request, res: Response) => {
  const params = SlugParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(404).json({ message: "Post not found" });

  try {
    const post = await prisma.post.findUnique({
      where: { slug: params.data.slug },
      include: {
        category: true,
        gallery: { orderBy: { order: "asc" } },
      },
    });
    if (!post) return res.status(404).json({ message: "Post not found" });

    res.status(200).json(post);
  } catch (error) {
    console.error("Failed to fetch post (admin):", error);
    res.status(500).json({ message: "Could not load post" });
  }
};

/* 
DELETE POST BY ID 
*/
export const deletePost = async (req: Request<{ id: string }>, res: Response) => {
  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid post id" });

  try {
    const post = await prisma.post.findUnique({
      where: { id: params.data.id },
      select: {
        bannerPublicId: true,
        gallery: { select: { publicId: true } },
      },
    });
    if (!post) return res.status(404).json({ message: "Post not found" });

    const publicIds = [post.bannerPublicId, ...post.gallery.map((img) => img.publicId)].filter((id): id is string => Boolean(id));

    await prisma.post.delete({ where: { id: params.data.id } });

    Promise.allSettled(publicIds.map((id) => cloudinary.uploader.destroy(id))).then((results) => {
      results.forEach((r, i) => {
        if (r.status === "rejected") {
          console.error(`Failed to delete Cloudinary asset ${publicIds[i]}`, r.reason);
        }
      });
    });

    res.status(204).send();
  } catch (error) {
    console.error("Failed to delete post:", error);
    res.status(500).json({ message: "Could not delete post" });
  }
};

/* UPDATED POST BY ID
  PROTECTED - ADMIN ONLY
*/

export const updatePost = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid post id" });

  const id = params.data.id;

  let body;
  try {
    body = {
      ...req.body,
      deleteImageIds: parseJsonField(req.body.deleteImageIds ?? "[]"),
      existingImagesMeta: parseJsonField(req.body.existingImagesMeta ?? "[]"),
      galleryMeta: parseJsonField(req.body.galleryMeta ?? "[]"),
    };
  } catch {
    return res.status(400).json({ message: "Invalid JSON field" });
  }

  const parsed = UpdatePostSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid post data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }
  const data = parsed.data;

  const uploadedPublicIds: string[] = [];

  try {
    // Find existing post
    const existingPost = await prisma.post.findUnique({
      where: { id },
      include: { gallery: true },
    });

    if (!existingPost) return res.status(404).json({ message: "Post not found" });

    // Get uploaded files
    const files = (req.files || {}) as BlogFliesType;

    const banner = files.bannerImage?.[0];
    const gallery = files.gallery ?? [];

    // Upload new banner
    let newBanner = null;

    if (banner) {
      const result = await uploadSingleFile(banner.buffer, "posts/bannerImage");
      newBanner = result;
      uploadedPublicIds.push(result.publicId);
    }

    // Upload new gallery images
    const newGalleryImages = await Promise.all(
      gallery.map(async (image, index) => {
        const result = await uploadSingleFile(image.buffer, "posts/blogGallery");

        uploadedPublicIds.push(result.publicId);

        return {
          url: result.url,
          publicId: result.publicId,
          alt: data.galleryMeta?.[index]?.alt ?? null,
          order: existingPost.gallery.length + index,
        };
      }),
    );

    // Find images to delete
    const deleteImageIds = data.deleteImageIds ?? [];
    const imagesToDelete = existingPost.gallery.filter((image) => deleteImageIds.includes(image.id));

    // uodate post
    const updatedPost = await prisma.$transaction(async (tx) => {
      await tx.post.update({
        where: { id },
        data: {
          ...(data.title !== undefined && { title: data.title }),
          ...(data.slug !== undefined && { slug: data.slug }),
          ...(data.subTitle !== undefined && { subTitle: data.subTitle }),
          ...(data.shortDescription !== undefined && {
            shortDescription: data.shortDescription,
          }),
          ...(data.content !== undefined && { content: data.content }),

          ...(data.tags !== undefined && { tags: data.tags }),
          ...(data.categoryId !== undefined && {
            categoryId: data.categoryId,
          }),

          ...(data.status !== undefined && { status: data.status }),
          ...(data.publishedAt !== undefined && {
            publishedAt: data.publishedAt,
          }),

          ...(data.bannerImageAlt !== undefined && {
            bannerImageAlt: data.bannerImageAlt,
          }),

          ...(data.metaTitle !== undefined && { metaTitle: data.metaTitle }),
          ...(data.metaDescription !== undefined && {
            metaDescription: data.metaDescription,
          }),
          ...(data.metaKeywords !== undefined && {
            metaKeywords: data.metaKeywords,
          }),
          ...(data.ogImage !== undefined && { ogImage: data.ogImage }),
          ...(data.canonicalUrl !== undefined && {
            canonicalUrl: data.canonicalUrl,
          }),

          ...(newBanner && {
            bannerImage: newBanner.url,
            bannerPublicId: newBanner.publicId,
          }),

          gallery: {
            ...(imagesToDelete.length > 0 && {
              deleteMany: {
                id: {
                  in: imagesToDelete.map((image) => image.id),
                },
              },
            }),

            ...(newGalleryImages.length > 0 && {
              create: newGalleryImages,
            }),
          },
        },
      });

      // Update alt text of existing images
      for (const image of data.existingImagesMeta ?? []) {
        if (deleteImageIds.includes(image.id)) continue;

        await tx.postGallery.updateMany({
          where: {
            id: image.id,
            postId: id,
          },
          data: {
            alt: image.alt ?? null,
          },
        });
      }

      return tx.post.findUnique({
        where: { id },
        include: {
          category: true,
          gallery: true,
        },
      });
    });

    uploadedPublicIds.length = 0;

    const oldPublicIds = [
      ...(newBanner && existingPost.bannerPublicId ? [existingPost.bannerPublicId] : []),
      ...imagesToDelete.map((image) => image.publicId),
    ].filter((publicId): publicId is string => Boolean(publicId));

    await Promise.allSettled(oldPublicIds.map((p) => cloudinary.uploader.destroy(p)));

    res.status(200).json({
      message: "Post updated successfully",
      updatedPost,
    });
  } catch (error) {
    await Promise.allSettled(uploadedPublicIds.map((p) => cloudinary.uploader.destroy(p)));

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") return res.status(409).json({ message: "A post with this slug already exists" });
      if (error.code === "P2003") return res.status(400).json({ message: "Category not found" });
    }
    console.error("Failed to update post:", error);
    res.status(500).json({ message: "Could not update post" });
  }
};

import { Response, Request } from "express";
import prisma from "../prismaClient";
import { PostCategorySchema } from "../schemas/blogCategory.schema";
import { Prisma } from "@prisma/client";

export const createPostCategory = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = PostCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid category data",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const category = await prisma.postCategory.create({ data: parsed.data });
    res.status(200).json(category);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: "Category already exists" });
    }
    console.error("Failed to create category:", error);
    res.status(500).json({ message: "Could not create category" });
  }
};

export const getBlogCategories = async (_req: Request, res: Response) => {
  try {
    const data = await prisma.postCategory.findMany({
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json(data);
  } catch (error) {
    console.error("Failed to fetch categories:", error);
    res.status(500).json({ message: "Could not load categories" });
  }
};

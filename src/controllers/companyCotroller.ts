import { Request, Response } from "express";
import prisma from "../prismaClient";
import { logger } from "../config/logger";
import { ValidationError } from "../helpers/error.helpers";
import { EditCompanySchema } from "../schemas/company.schema";
import cloudinary from "../config/cloudinary";
import { uploadSingleFile } from "../services/cloundinary.service";

/* get company profile */
export const getCompanyProfile = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const user = await prisma.user.findUnique({
      where: {
        id: userId,
      },
      include: {
        company: true,
      },
    });
    if (!user?.company) {
      return res.status(404).json({ message: "Company not found" });
    }

    res.status(200).json(user.company);
  } catch (error) {
    console.error("Failed to fetch company profile:", error);
    res.status(500).json({ message: "Could not load company profile" });
  }
};

/* edit company profile */
export const editCompnyProfile = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const parsed = EditCompanySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid company data", errors: parsed.error.flatten().fieldErrors });
  }

  let newLogo: { url: string; publicId: string } | null = null;

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        company: true,
      },
    });

    if (!user?.company) return res.status(404).json({ message: "Company not found" });
    const { id: companyId, logoPublicId: oldPublicId } = user.company;

    /*
     * Upload new logo
     */
    if (req.file) {
      newLogo = await uploadSingleFile(req.file.buffer, "companies/logos");
    }

    /*
     * Update in database
     */
    let updated;
    try {
      updated = await prisma.company.update({
        where: { id: companyId },
        data: {
          ...parsed.data,
          ...(newLogo && {
            logo: newLogo.url,
            logoPublicId: newLogo.publicId,
          }),
        },
      });
    } catch (error) {
      if (newLogo) {
        await cloudinary.uploader.destroy(newLogo.publicId).catch(() => {});
      }
      throw error;
    }

    /*
     * Delete previous logo from Cloudinary
     */
    if (newLogo && oldPublicId) {
      cloudinary.uploader.destroy(oldPublicId).catch((err) => logger.error({ err }, "Failed to delete old company logo"));
    }

    res.status(200).json({ data: updated });
  } catch (error) {
    console.error("Failed to update company profile:", error);
    res.status(500).json({ message: "Could not update company profile" });
  }
};

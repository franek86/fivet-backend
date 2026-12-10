import { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";
import { v2 as cloudinary } from "cloudinary";

import prisma from "../prismaClient";
import { logger } from "../config/logger";
import { sendOtp } from "../helpers/auth.helpers";
import { AuthError, ConflictError, NotFoundError, ValidationError } from "../helpers/error.helpers";
import { createOTP, verifyOtp } from "../services/otp.service";

import { ChangePasswordSchema, ConfirmEmailChangeSchema, FreezeAccountSchema, RequestEmailChangeSchema } from "../schemas/settings.schema";
import { Prisma } from "@prisma/client";

const getCurrentUser = async (req: Request) => {
  const userId = req.user?.userId;
  if (!userId) throw new AuthError("Unauthorized.");

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      password: true,
      fullName: true,
      avatarPublicId: true,
    },
  });

  if (!user) throw new NotFoundError("User not found.");
  return user;
};

/* CHANGE PASSWORD */
export const changePassword = async (req: Request, res: Response, next: NextFunction) => {
  const parsed = ChangePasswordSchema.safeParse(req.body);
  if (!parsed.success) return next(new ValidationError("Invalid password data.", parsed.error.flatten().fieldErrors));

  try {
    const { currentPassword, newPassword } = parsed.data;
    const user = await getCurrentUser(req);

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) return next(new AuthError("Current password is incorrect."));

    if (await bcrypt.compare(newPassword, user.password)) {
      return next(new ValidationError("New password cannot be the same as the old password."));
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });

    res.status(200).json({ message: "Password changed successfully." });
  } catch (error) {
    next(error);
  }
};

/* CHANGE EMAIL - step 1: send OTP to the new address */
export const requestEmailChange = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = RequestEmailChangeSchema.safeParse(req.body);
    if (!parsed.success) return next(new ValidationError("Invalid email data.", parsed.error.flatten().fieldErrors));

    const { email, password } = parsed.data;
    const user = await getCurrentUser(req);

    if (!(await bcrypt.compare(password, user.password))) {
      throw new AuthError("Password is incorrect.");
    }

    const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (taken) throw new ConflictError("Email is already in use.");

    const otp = await createOTP(email);
    if (otp) {
      await sendOtp(user.fullName, email, "user-activation-email", otp);
    }
    res.status(200).json({ message: "OTP sent to the new email address." });
  } catch (error) {
    next(error);
  }
};

/* CHANGE EMAIL - step 2: verify OTP and switch */
export const confirmEmailChange = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = ConfirmEmailChangeSchema.safeParse(req.body);
    if (!parsed.success) return next(new ValidationError("Invalid verification data.", parsed.error.flatten().fieldErrors));

    const { email, otp } = parsed.data;
    const user = await getCurrentUser(req);

    await verifyOtp(email, otp);

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { email },
      select: { id: true, email: true },
    });

    res.status(200).json(updated);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return next(new ConflictError("Email is already in use."));
    }
    next(error);
  }
};

/* CHANGE AVATAR */
export const changeAvatar = async (req: Request, res: Response, next: NextFunction) => {
  let uploadedPublicId: string | undefined;

  try {
    const file = req.file;

    if (!file) {
      throw new ValidationError("Image is required.");
    }

    const user = await getCurrentUser(req);

    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            folder: "avatars",
            resource_type: "image",
            allowed_formats: ["jpg", "jpeg", "png", "webp"],
            transformation: [
              {
                width: 512,
                height: 512,
                crop: "fill",
                gravity: "auto",
              },
              {
                quality: "auto",
                fetch_format: "auto",
              },
            ],
          },
          (error, result) => {
            if (error) {
              return reject(error);
            }

            if (!result?.secure_url || !result.public_id) {
              return reject(new Error("Cloudinary returned an invalid upload response."));
            }
            resolve(result);
          },
        )
        .end(file.buffer);
    });

    uploadedPublicId = result.public_id;

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { avatar: result.secure_url, avatarPublicId: result.public_id },
      select: { id: true, avatar: true },
    });

    // Delete old avatar only after successful DB update
    if (user.avatarPublicId) {
      try {
        await cloudinary.uploader.destroy(user.avatarPublicId);
      } catch (error) {
        logger.warn({ err: error, publicId: user.avatarPublicId }, "Failed to delete old avatar from Cloudinary");
      }
    }

    res.status(200).json(updated);
  } catch (error) {
    // Cleanup uploaded image if database update failed
    if (uploadedPublicId) {
      try {
        await cloudinary.uploader.destroy(uploadedPublicId);
      } catch (cleanupError) {
        logger.error({ err: cleanupError, publicId: uploadedPublicId }, "Failed to cleanup uploaded avatar");
      }
    }

    next(error);
  }
};

/* FREEZE ACCOUNT */
export const freezeAccount = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = FreezeAccountSchema.safeParse(req.body);
    if (!parsed.success) return next(new ValidationError("Password is required.", parsed.error.flatten().fieldErrors));

    const user = await getCurrentUser(req);

    const isValidPassword = await bcrypt.compare(parsed.data.password, user.password);
    if (!isValidPassword) throw new AuthError("Password is incorrect.");

    await prisma.user.update({
      where: { id: user.id },
      data: { isFrozen: true, frozenAt: new Date() },
    });

    const isProduction = process.env.NODE_ENV === "production";
    const cookiesOption = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? ("none" as const) : ("lax" as const),
      path: "/",
    };
    res.clearCookie("access_token", cookiesOption);
    res.clearCookie("refresh_token", cookiesOption);

    res.status(200).json({ message: "Account frozen. Log in again to restore it." });
  } catch (error) {
    next(error);
  }
};

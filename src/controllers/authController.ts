import { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";

import prisma from "../prismaClient";

import { sendOtp } from "../helpers/auth.helpers";
import { AuthError, ConflictError, NotFoundError, ValidationError } from "../helpers/error.helpers";
import { NotificationType, Prisma } from "@prisma/client";

import { logger } from "../config/logger";
import { formatDate } from "../helpers/date.helpers";
import { setCookie } from "../utils/cookies/setCookies";
import { sendEmail } from "../utils/sendMail";

import {
  ForgotPasswordSchema,
  LoginSchema,
  RegisterUserSchema,
  ResetPasswordSchema,
  VerifyOtpSchema,
  VerifyUserSchema,
} from "../schemas/auth.schema";

import { createOTP, verifyOtp } from "../services/otp.service";

import { sendAdminNotification } from "./notificationController";
import {
  generateAccessToken,
  generatePasswordResetToken,
  generateRefreshToken,
  hashFingerprint,
  verifyPasswordResetToken,
  verifyRefreshToken,
} from "../services/token.service";

const DUMMY_HASH = bcrypt.hashSync("dummy-password", 12);

/* -------------------------------------------------------------------------- */
/* REGISTER */
/* -------------------------------------------------------------------------- */
export const registerUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = RegisterUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new ValidationError("Invalid registration data.", parsed.error.flatten().fieldErrors));
    }

    const { email, fullName } = parsed.data;

    const existingUser = await prisma.user.findUnique({ where: { email } });

    if (!existingUser) {
      const otp = await createOTP(email);
      if (otp) {
        await sendOtp(fullName, email, "user-activation-email", otp);
        logger.info("Registration OTP sent");
      }
    }
    res.status(200).json({
      message: "If this email can be registered, an OTP has been sent.",
    });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* VERIFY USER */
/* -------------------------------------------------------------------------- */
export const verifyUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = VerifyUserSchema.safeParse(req.body);

    if (!parsed.success) {
      return next(new ValidationError("Invalid verification data.", parsed.error.flatten().fieldErrors));
    }

    const { email, fullName, role, password, city, country, address, zipCode, companyName, companyRegistrationNumber, otp } = parsed.data;

    await verifyOtp(email, otp);

    //Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    const newUser = await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: companyName || "",
          vat: companyRegistrationNumber,
          city,
          country,
        },
      });

      const user = await tx.user.create({
        data: {
          email,
          password: hashedPassword,
          fullName,
          role,
          companyId: company.id,
          city,
          country,
          address,
          zipCode,
        },
      });

      if (role === "BROKER") {
        await tx.brokerProfile.create({
          data: { userId: user.id, verificationStatus: "PENDING" },
        });
      }

      if (role === "OWNER") {
        await tx.ownerProfile.create({
          data: { userId: user.id, verificationStatus: "PENDING" },
        });
      }

      return user;
    });

    const accessToken = generateAccessToken({ id: newUser.id, role: newUser.role });
    const refreshToken = generateRefreshToken(newUser.id);

    setCookie(res, "access_token", accessToken, 5 * 60 * 1000);
    setCookie(res, "refresh_token", refreshToken, 7 * 24 * 60 * 60 * 1000);

    logger.info(`User registered successfully: ${newUser.id}`);

    res.status(201).json({
      success: true,
      message: "User registered successfully!",
    });

    notifyAdminAboutNewUser(newUser).catch((err) => logger.error("Admin notify failed", err));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return next(new ConflictError("User already exists."));
    }
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* LOGIN */
/* -------------------------------------------------------------------------- */
export const loginUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = LoginSchema.safeParse(req.body);

    if (!parsed.success) {
      return next(new ValidationError("Invalid login credentials.", parsed.error.flatten().fieldErrors));
    }

    const { email, password, rememberMe } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });
    const validatePassword = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);

    if (!user || !validatePassword) {
      throw new AuthError("Invalid credentials.");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLogin: new Date(),
        ...(user.isFrozen && { isFrozen: false, frozenAt: null }),
      },
    });

    const accessToken = generateAccessToken({ id: user.id, role: user.role });
    const refreshToken = generateRefreshToken(user.id, rememberMe ? "30d" : "7d");

    setCookie(res, "access_token", accessToken, 5 * 60 * 1000);
    setCookie(res, "refresh_token", refreshToken, (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000);

    res.json({
      message: "User loggedin successfully",
      accessToken,
    });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* REFRESH TOKEN */
/* -------------------------------------------------------------------------- */
export const refreshToken = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.cookies.refresh_token;
    if (!token) {
      throw new AuthError("No refresh token provided.");
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(token);
    } catch {
      throw new AuthError("Invalid refresh token.");
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });

    if (!user || user.isFrozen) {
      throw new AuthError("Invalid refresh token.");
    }

    const accessToken = generateAccessToken({ id: user.id, role: user.role });
    setCookie(res, "access_token", accessToken, 5 * 60 * 1000);

    res.json({
      success: true,
      accessToken: accessToken,
    });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* CURRENT USER */
/* -------------------------------------------------------------------------- */
export const userMe = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;

    if (!userId) throw new AuthError("Unauthorized.");

    const role = req.user?.role;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        subscription: {
          select: {
            plan: true,
          },
        },
        isActive: true,
        avatar: true,
        company: true,
        brokerProfile: role === "BROKER" ? { select: { verificationStatus: true } } : false,
        ownerProfile: role === "OWNER" ? { select: { verificationStatus: true } } : false,
      },
    });

    if (!user) throw new AuthError("Unauthorized.");

    const { brokerProfile, ownerProfile, ...rest } = user;

    return res.status(200).json({
      ...rest,
      avatar: user.avatar ?? "",
      verificationStatus: brokerProfile?.verificationStatus ?? ownerProfile?.verificationStatus ?? null,
    });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* LOGOUT */
/* -------------------------------------------------------------------------- */
export const logout = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isProduction = process.env.NODE_ENV === "production";

    const cookiesOption = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? ("none" as const) : ("lax" as const),
    };

    res.clearCookie("access_token", cookiesOption);
    res.clearCookie("refresh_token", cookiesOption);

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* FORGET PASSWORD */
/* -------------------------------------------------------------------------- */
export const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = ForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new ValidationError("Invalid email address.", parsed.error.flatten().fieldErrors));
    }

    const { email } = parsed.data;
    const user = await prisma.user.findUnique({ where: { email } });

    if (user) {
      // generate otp
      const otp = await createOTP(email);
      if (otp) {
        await sendOtp(user.fullName, email, "forgot-password-email", otp).catch((err) =>
          logger.error({ err }, "Forgot password email failed"),
        );
      }
    }

    res.status(200).json({ message: "If an account exists for this email, an OTP has been sent." });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* VERIFY PASSWORD RESET OTP */
/* -------------------------------------------------------------------------- */
export const verifyForgotPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = VerifyOtpSchema.safeParse(req.body);

    if (!parsed.success) {
      return next(new ValidationError("Invalid OTP data.", parsed.error.flatten().fieldErrors));
    }

    const { email, otp } = parsed.data;
    await verifyOtp(email, otp);

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, password: true },
    });

    if (!user) throw new ValidationError("Invalid or expired code.");

    const resetToken = generatePasswordResetToken(user.id, user.password);

    res.status(200).json({ resetToken });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* RESET PASSWORD */
/* -------------------------------------------------------------------------- */
export const resetUserPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = ResetPasswordSchema.safeParse(req.body);

    if (!parsed.success) {
      return next(new ValidationError("Invalid password reset data.", parsed.error.flatten().fieldErrors));
    }

    const { resetToken, newPassword } = parsed.data;

    let decoded;
    try {
      decoded = verifyPasswordResetToken(resetToken);
    } catch (error) {
      throw new AuthError("Invalid or expired reset token.");
    }

    if (decoded.purpose !== "password-reset") {
      throw new AuthError("Invalid password reset token.");
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });

    if (!user || decoded.pv !== hashFingerprint(user.password)) {
      throw new NotFoundError("User not found.");
    }

    //compare new password with the existing one
    if (await bcrypt.compare(newPassword, user.password)) {
      throw new ValidationError("New password cannot be the same as the old password.");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(newPassword, 12) },
    });

    res.status(200).json({ message: "Password reset successfully!" });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* NOTIFY ADMIN */
/* -------------------------------------------------------------------------- */
/**
 * Notify admin about new register user
 */
const notifyAdminAboutNewUser = async (user: { id: string; fullName: string; role: string; createdAt: Date }): Promise<void> => {
  if (user.role === "ADMIN") {
    return;
  }

  const admin = await prisma.user.findFirst({
    where: {
      role: "ADMIN",
    },
    select: {
      id: true,
      email: true,
    },
  });

  if (!admin) {
    logger.warn("No admin found, new user notification skipped");
    return;
  }

  const results = await Promise.allSettled([
    sendAdminNotification(`New user created: ${user.fullName}`, NotificationType.INFO),
    sendEmail(admin.email, "New User created", "user-notification-email", {
      userName: user.fullName,
      role: user.role,
      createdAt: formatDate(user.createdAt.toISOString()),
      reviewUrl: `${process.env.FRONTEND_URL}/admin/users/${user.id}`,
    }),
  ]);

  for (const r of results) {
    if (r.status === "rejected") {
      logger.error({ err: r.reason }, "Admin notification step failed");
    }
  }
};

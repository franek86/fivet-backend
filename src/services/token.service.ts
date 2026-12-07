import jwt from "jsonwebtoken";
import crypto from "crypto";

type TokenUserType = {
  id: string;
  role: string;
};

type RefreshTokenPayload = {
  userId: string;
};

type ResetPayload = { userId: string; purpose: "password-reset"; pv: string };

/**
 * Create short-lived access token
 * Expires in 5 minutes
 *  */
export const generateAccessToken = (user: TokenUserType): string => {
  return jwt.sign(
    {
      userId: user.id,
      role: user.role,
    },
    process.env.JWT_SECRET as string,
    { expiresIn: "5m" },
  );
};

/**
 * Create refresh token
 * Expires in 7 days or 30 days
 *  */
export const generateRefreshToken = (userId: string, expiresIn: "7d" | "30d" = "7d"): string => {
  return jwt.sign({ userId }, process.env.REFRESH_SECRET as string, {
    expiresIn: expiresIn,
  });
};

export const hashFingerprint = (passwordHash: string): string =>
  crypto.createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);

/**
 * Verify refresh token
 */
export const verifyRefreshToken = (token: string): RefreshTokenPayload => {
  return jwt.verify(token, process.env.REFRESH_SECRET as string) as RefreshTokenPayload;
};

/**
 * Creates a short-lived token used only after a successfull
 * password-reset OTP verification
 */
export const generatePasswordResetToken = (userId: string, passwordHash: string): string => {
  return jwt.sign({ userId, purpose: "password-reset", pv: hashFingerprint(passwordHash) }, process.env.RESET_SECRET as string, {
    expiresIn: "10m",
  });
};

/**
 * Verify token for password reset OTP
 */
export const verifyPasswordResetToken = (token: string): ResetPayload => {
  return jwt.verify(token, process.env.RESET_SECRET as string) as ResetPayload;
};

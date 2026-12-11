import { SubscriptionPlan } from "@prisma/client";
import { z } from "zod";

/**
 * Enums (match Prisma enums exactly)
 */
export const RoleEnum = z.enum(["BROKER", "OWNER", "BUYER"]);
export const SubscriptionEnum = z.enum(["STARTER", "PREMIUM", "STANDARD"]);

export const idParamsSchema = z.object({
  id: z.string().uuid(),
});

/**
 * Base reusable fields
 */
const uuidSchema = z.string().uuid();
const emailSchema = z.string().trim().toLowerCase().email("Invalid email format").min(5).max(255);
const passwordSchema = z.string().min(6, "Password must be at least 6 characters");
const nameSchema = z.string().trim().min(2, "Full name too short").max(100);
const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().max(255).trim().optional().nullable());

export const UserSchema = z.object({
  id: uuidSchema,
  email: emailSchema,
  password: passwordSchema,
  fullName: nameSchema,
  role: RoleEnum.default("BUYER"),
  subscription: SubscriptionEnum.default("STARTER"),
  stripeCustomerId: z.string().optional().nullable(),
  lastLogin: z.date().optional().nullable(),
  isActive: z.boolean().default(false),
  address: z.string().optional(),
  zipCode: z.string().optional(),
  city: optionalString,
  country: optionalString,
  avatar: z.string().optional(),
  businessEmail: z.string().optional(),
  businessPhone: z.string().optional(),
  businessWeb: z.string().optional(),
  companyName: optionalString,
  companyRegistrationNumber: z.string().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const PublicUserSchema = UserSchema.omit({
  password: true,
  stripeCustomerId: true,
});

export const UserMeResponseSchema = UserSchema.pick({
  id: true,
  role: true,
  fullName: true,
  subscription: true,
  isActive: true,
  avatar: true,
  companyName: true,
}).extend({
  brokerProfile: z.object({
    verificationStatus: z.enum(["PENDING", "VERIFIED", "REJECTED", "SUSPENDED"]),
  }),
  ownerProfile: z.object({
    verificationStatus: z.enum(["PENDING", "VERIFIED", "REJECTED", "SUSPENDED"]),
  }),
});

export const UserFilterSchema = z.object({
  plan: z
    .string()
    .optional()
    .transform((value) =>
      value
        ? value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
        : [],
    )
    .pipe(z.array(z.nativeEnum(SubscriptionPlan)).max(10)),
  role: z
    .union([z.enum(["BROKER", "OWNER", "BUYER"]), z.array(z.enum(["BROKER", "OWNER", "BUYER"]))])
    .transform((value) => (Array.isArray(value) ? value : [value]))
    .optional(),
  search: z.string().trim().optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  createdFrom: z.string().date().optional(),
  createdTo: z.string().date().optional(),
  sortBy: z.enum(["createdAt", "fullName", "lastLogin"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
});

/* ALL OWNER FILTER QUERY SCHEMA*/
export const OwnersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  sortBy: z.enum(["createdAt", "fullName"]).default("fullName"),
  order: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

/* BROKERS FILTER SCHEMA */
export const BrokersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  sortBy: z.enum(["createdAt", "fullName"]).default("fullName"),
  order: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

/* ALL OWNER FILTER */
export const OwnerFilterSchema = UserFilterSchema.extend({
  status: z.enum(["REVOKED", "DECLINED", "ACCEPTED", "PENDING"]).optional(),
});

export type OwnerFilterType = z.infer<typeof OwnerFilterSchema>;
export type UserFilterType = z.infer<typeof UserFilterSchema>;
export type UserSchema = z.infer<typeof UserSchema>;

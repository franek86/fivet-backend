import { z } from "zod";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const optionalText = (max: number) => z.preprocess(emptyToUndefined, z.string().trim().max(max).optional());
const optionalPositive = z.preprocess(emptyToUndefined, z.coerce.number().nonnegative().optional());
const optionalDate = z.preprocess(emptyToUndefined, z.coerce.date().optional());

export const CreateShipSchema = z.object({
  shipName: z.string().trim().min(1).max(150),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  typeId: z.string().trim().min(1),
  imo: z.coerce.number().int().min(1000000).max(9999999),
  buildYear: z.coerce
    .number()
    .int()
    .min(1900)
    .max(new Date().getFullYear() + 1),
  buildCountry: optionalText(60),
  flag: optionalText(60),

  price: z.coerce.number().nonnegative().max(1_000_000_000),
  currency: z.enum(["EUR", "USD", "GBP"]).optional(),

  mainEngine: optionalText(150),
  enginePower: optionalText(60),

  dwt: z.coerce.number().positive().max(1_000_000),
  lengthOverall: z.coerce.number().positive().max(500),
  netTonnage: optionalPositive,
  grossTonnage: optionalPositive,
  beam: z.coerce.number().positive().max(100),
  draft: z.coerce.number().positive().max(50),
  cargoCapacity: optionalText(100),

  fuelType: optionalText(60),
  cruisingSpeed: optionalPositive,

  classNotation: optionalText(100),
  ssDueDate: optionalDate,
  ddDueDate: optionalDate,
  currentPort: optionalText(100),
  nextPort: optionalText(100),

  description: optionalText(5000),
  mainImageAlt: optionalText(150),
});

export const idParamsSchema = z.object({
  id: z.string().uuid(),
});

export const EditShipSchema = CreateShipSchema.partial();
export const PublishBodySchema = z.object({ isPublished: z.boolean() });
export const ReviewBodySchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("VERIFIED") }),
  z.object({ status: z.literal("REJECTED"), rejectionReason: z.string().trim().min(1).max(500) }),
]);

export type CreateShipInput = z.infer<typeof CreateShipSchema>;
export type EditShipInput = z.infer<typeof EditShipSchema>;

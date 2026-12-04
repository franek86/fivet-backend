import type { Response, Request } from "express";
import { Prisma } from "@prisma/client";
import geoip from "geoip-lite";

import prisma from "../prismaClient";
import { AddressBookFilterSchema, AddressBookSchema, idParamsSchema, UpdateAddressBookSchema } from "../schemas/addressBook.schema";
import { countries } from "../utils/countries";
import { buildPageMeta } from "../utils/pagination";

/* -------------------------------------------------------------------------- */
/* Types */
/* -------------------------------------------------------------------------- */
type AddressBookParams = { id: string };

const findContactByEmail = (userId: string, email: string) =>
  prisma.addressBook.findFirst({
    where: { userId, email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });

/* -------------------------------------------------------------------------- */
/* GET ADDRESS BOOK */
/* -------------------------------------------------------------------------- */
/**
 * Supports:
 * Search by full name, email and address.
 * Pagination
 * Sort by create date
 * */
export const getAddressBook = async (req: Request, res: Response) => {
  const userId = req.user?.userId;

  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = AddressBookFilterSchema.safeParse(req.query);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid filters",
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const { search, sortBy, order, page, limit } = parsed.data;

  const where: Prisma.AddressBookWhereInput = {
    userId,
    ...(search && {
      OR: [
        { fullName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { address: { contains: search, mode: "insensitive" } },
      ],
    }),
  };

  try {
    const [address, total] = await Promise.all([
      prisma.addressBook.findMany({
        where,
        orderBy: {
          [sortBy]: order,
        },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.addressBook.count({ where }),
    ]);

    res.status(200).json({
      address,
      meta: buildPageMeta(total, page, limit),
    });
  } catch (error) {
    console.error("Failed to fetch address book:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* -------------------------------------------------------------------------- */
/* GET SINGLE ADDRESS BOOK */
/* -------------------------------------------------------------------------- */

/**
 *  Returns single address book belonging to the authenticated user
 * */
export const getSingleAddressBook = async (req: Request<AddressBookParams>, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const { id } = req.params;
  if (!id) {
    return res.status(400).json({ message: "Address book ID are required" });
  }

  try {
    const address = await prisma.addressBook.findFirst({ where: { id, userId } });
    if (!address) {
      return res.status(404).json({ message: "Address book not found" });
    }

    res.status(200).json(address);
  } catch (error) {
    console.error("Failed to fetch address book entry:", error);
    res.status(500).json({ message: "Could not load contact" });
  }
};

/* -------------------------------------------------------------------------- */
/* CREATE ADDRESS BOOK */
/* -------------------------------------------------------------------------- */

/**
 * Create address book entry for the authenicated user
 */
export const createAddressBook = async (req: Request, res: Response) => {
  const userId = req.user?.userId;

  if (!userId) {
    return res.status(401).json({
      message: "Unauthorized",
    });
  }

  const parsed = AddressBookSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid address data", errors: parsed.error.flatten().fieldErrors });
  }
  try {
    if (parsed.data.email && (await findContactByEmail(userId, parsed.data.email))) {
      return res.status(409).json({ message: "Contact already exists in the address book" });
    }

    const address = await prisma.addressBook.create({
      data: {
        ...parsed.data,
        userId,
      },
    });
    res.status(201).json(address);
  } catch (error) {
    console.error("Failed to create address book entry:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* -------------------------------------------------------------------------- */
/* UPDATE ADDRESS BOOK */
/* -------------------------------------------------------------------------- */

/**
 * Updates an address belonging to the authenticated user.
 */
export const updateAddressBook = async (req: Request<{ id: string }>, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid contact id" });

  const parsed = UpdateAddressBookSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid address data", errors: parsed.error.flatten().fieldErrors });
  }

  const { id } = params.data;
  const data = parsed.data;

  try {
    const address = await prisma.addressBook.findFirst({ where: { id, userId }, select: { id: true } });

    if (!address) return res.status(404).json({ message: "Address book not found" });

    if (data.email) {
      const dup = await prisma.addressBook.findFirst({
        where: { userId, id: { not: id }, email: { equals: data.email, mode: "insensitive" } },
        select: { id: true },
      });
      if (dup) {
        return res.status(409).json({ message: "Contact with this email already exists" });
      }
    }

    const updatedAddress = await prisma.addressBook.update({
      where: { id },
      data,
    });

    res.status(200).json({
      message: "Address book successfully updated.",
      address: updatedAddress,
    });
  } catch (error) {
    console.error("Failed to update address book entry:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* -------------------------------------------------------------------------- */
/* DELETE ADDRESS BOOOK */
/* -------------------------------------------------------------------------- */

/**
 *  Delete address book belonging to the authenticated suer
 */
export const deleteAddressBook = async (req: Request<AddressBookParams>, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const params = idParamsSchema.safeParse(req.params);
  if (!params.success) return res.status(400).json({ message: "Invalid contact id" });

  try {
    const result = await prisma.addressBook.deleteMany({
      where: { id: params.data.id, userId },
    });
    if (result.count === 0) return res.status(404).json({ message: "Contact not found" });

    res.status(204).send();
  } catch (error) {
    console.error("Failed to delete address book entry:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/* -------------------------------------------------------------------------- */
/* GEO COUNTRY PHONE CODE */
/* -------------------------------------------------------------------------- */

/**
 * Detects the user's country from they IP address
 * and returs corresponding contry information
 * */

export const getCountryPhoneCode = async (req: Request, res: Response) => {
  try {
    const ip = (req.ip ?? "").replace(/^::ffff:/, "");
    const countryCode = geoip.lookup(ip)?.country ?? "US";

    const country = countries.find((c) => c.code === countryCode) ?? countries.find((c) => c.code === "US");

    if (!country) {
      return res.status(500).json({ message: "Could not detect country" });
    }

    res.status(200).json(country);
  } catch (error) {
    console.error("Failed to detect country:", error);
    res.status(500).json({ message: "Could not detect country" });
  }
};

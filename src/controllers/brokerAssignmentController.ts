import { NextFunction, Request, Response } from "express";

import { EditBrokerRequestSchema, SendBrokerRequestSchema } from "../schemas/sendBrokerRequest.schema";
import { sendBrokerRequestToOwnerService, updateBrokerRequestService } from "../services/brokerAssignment.service";
import { AuthError, ValidationError } from "../helpers/error.helpers";

/* -------------------------------------------------------------------------- */
/* SEND BROKER REQUEST TO USER */
/* -------------------------------------------------------------------------- */
export const sendBrokerRequestToOwner = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const brokerId = req.user?.userId;
    if (!brokerId) throw new AuthError("Unauthorized");

    const parsed = SendBrokerRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new ValidationError("Invalid broker request data", parsed.error.flatten().fieldErrors);
    }

    const assignment = await sendBrokerRequestToOwnerService(brokerId, parsed.data.ownerId);

    res.status(201).json({
      id: assignment.id,
      status: assignment.status,
    });
  } catch (error) {
    next(error);
  }
};

/* -------------------------------------------------------------------------- */
/* UPDATE BROKER REQUEST */
/* -------------------------------------------------------------------------- */
export const editBrokerRequestToUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ownerId = req.user?.userId;

    if (!ownerId) throw new AuthError("Unauthorized");

    const parsed = EditBrokerRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new ValidationError("Invalid broker request data", parsed.error.flatten().fieldErrors);
    }

    const { brokerId, id, status } = parsed.data;

    const result = await updateBrokerRequestService({ id, brokerId, ownerId, status });

    res.status(200).json({
      brokerRequest: result.brokerRequest,
      conversation: result.conversation,
    });
  } catch (error) {
    next(error);
  }
};

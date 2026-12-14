import type { Notification, Message, VerificationStatus } from "@prisma/client";

export type ServerEvents = {
  "notification:new": { notification: Notification; unreadCount: number };
  "notification:updated": { notification: Notification; unreadCount: number };
  "notification:count": { count: number };
  "inquiry:new": { id: string; shipId: string };
  "ship:published": { shipId: string; shipName: string };
  "ship:reviewed": { shipId: string; listingStatus: "VERIFIED" | "REJECTED" };
  "message:new": Message;
  "message:notification": {
    conversationId: string;
    messageId: string;
    senderId: string;
    content: string;
    createdAt: Date;
  };
  "conversation:read": { conversationId: string; readerId: string };
  "conversation:new": { id: string };
  "account:verified": { verificationStatus: VerificationStatus };
};

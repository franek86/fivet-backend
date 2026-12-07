import prisma from "../prismaClient";
import { emitToRoom } from "../socket/emit";
import { rooms } from "../socket/rooms";
import type { Notification } from "@prisma/client";

export const countUnread = (userId: string | null) => prisma.notification.count({ where: { userId, isRead: false } });

export async function pushNotification(notification: Notification) {
  const unreadCount = await countUnread(notification.userId);
  emitToRoom(rooms.user(notification.userId), "notification:new", {
    notification,
    unreadCount,
  });
}

export async function pushUnreadCount(userId: string) {
  const count = await countUnread(userId);
  emitToRoom(rooms.user(userId), "notification:count", { count });
}

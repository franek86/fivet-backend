import http from "http";
import { Server, Socket } from "socket.io";
import jwt from "jsonwebtoken";

import { CustomJwtPayload } from "../middleware/verifyToken";
import { registerChatHandlers } from "./chat.socket.service";
import { AuthError } from "../helpers/error.helpers";

declare module "socket.io" {
  interface Socket {
    user: CustomJwtPayload;
  }
}
let io: Server | undefined;

/**
 * Online users
 * A user can have multiple connections
 * Example: userId -> Set(socketId1, socketId2)
 */
export const onlineUsers = new Map<string, Set<string>>();

/**
 *
 * HELPERS
 */

const getOnlineUserIds = (): string[] => {
  return Array.from(onlineUsers.keys());
};

const addOnlineUser = (userId: string, socketId: string): boolean => {
  let sockets = onlineUsers.get(userId);

  const wasOffline = !sockets;

  if (!sockets) {
    sockets = new Set<string>();
    onlineUsers.set(userId, sockets);
  }

  sockets.add(socketId);

  return wasOffline;
};

const removeOnlineUser = (userId: string, socketId: string): boolean => {
  const sockets = onlineUsers.get(userId);

  if (!sockets) {
    return false;
  }

  sockets.delete(socketId);

  if (sockets.size === 0) {
    onlineUsers.delete(userId);
    return true;
  }

  return false;
};

const allowedOrigins = [process.env.FRONTEND_URL, process.env.WEB_URL].filter((o): o is string => Boolean(o));

/* -------------------------------------------------------------------------- */
/* Initialize Socket.IO   */
/* -------------------------------------------------------------------------- */
export const initializeSocket = (server: http.Server) => {
  const ioServer = new Server(server, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });
  io = ioServer;

  /* -------------------------------------------------------------------------- */
  /* Socket authentication  */
  /* -------------------------------------------------------------------------- */
  ioServer.use((socket, next) => {
    const cookieHeader = socket.handshake.auth?.token;
    if (typeof cookieHeader !== "string" || !cookieHeader) {
      return next(new AuthError("Unauthorized"));
    }

    try {
      const payload = jwt.verify(cookieHeader, process.env.JWT_SECRET as string) as CustomJwtPayload;
      if (!payload.userId) return next(new AuthError("Unauthorized"));

      socket.user = payload;

      next();
    } catch (err) {
      next(new AuthError("Unauthorized"));
    }
  });

  /* -------------------------------------------------------------------------- */
  /* CONNECTION */
  /* -------------------------------------------------------------------------- */
  ioServer.on("connection", (socket: Socket) => {
    const { userId, role } = socket.user;

    // User room
    socket.join(`user:${userId}`);

    // Admin room
    if (role === "ADMIN") {
      socket.join("admin-room");
      socket.emit("users:online", { userIds: Array.from(onlineUsers.keys()) });
    } else if (addOnlineUser(userId, socket.id)) {
      ioServer.to("admin-room").emit("user:online", { userId });
    }

    /* const wasOffline = addOnlineUser(userId, socket.id);
    socket.emit("users:online", {
      userId: getOnlineUserIds(),
    });
    if (wasOffline) {
      socket.broadcast.emit("user:online", {
        userId,
      });
    }
    ioServer.to("admin-room").emit("user:count", {
      count: onlineUsers.size,
    }); */

    // Chat handlers
    registerChatHandlers(socket, userId);

    // Disconnect socket
    socket.on("disconnect", () => {
      if (role === "ADMIN") return;

      if (removeOnlineUser(userId, socket.id)) {
        ioServer.to("admin-room").emit("user:offline", { userId });
      }
    });
    /*  socket.on("disconnect", () => {
      const wentOffline = removeOnlineUser(userId, socket.id);

      if (wentOffline) {
        socket.broadcast.emit("user:offline", {
          userId,
        });
      }

      ioServer.to("admin-room").emit("user:count", {
        count: onlineUsers.size,
      });
    }); */
  });
};

export const getIO = (): Server => {
  if (!io) {
    throw new Error("Socket.io not initialized");
  }
  return io;
};

import { Socket } from "socket.io";
import { getIO } from "./socket.service";

import prisma from "../prismaClient";

import { logger } from "../config/logger";

import { ConversationIdSchema, SendMessageSchema } from "../schemas/chat.schema";

const getConversationRoom = (conversationId: string) => `conversation:${conversationId}`;
const getUserRoom = (userId: string) => `user:${userId}`;

//Helpers
const getUserConversation = async (conversationId: string, userId: string) => {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, ownerId: true, brokerId: true, status: true },
  });
  if (!conversation) return null;

  const isParticipant = conversation.ownerId === userId || conversation.brokerId === userId;
  return isParticipant ? conversation : null;
};

//Chat error
const emitChatError = (socket: Socket, message: string) => {
  socket.emit("chat:error", { message });
};

// rate limit: max 10 messages per 10 sek in socket
const WINDOW_MS = 10_000;
const MAX_MESSAGES = 10;

/* -------------------------------------------------------------------------- */
/* CHAT HANDLERS */
/* -------------------------------------------------------------------------- */
export const registerChatHandlers = (socket: Socket, userId: string) => {
  const sentAt: number[] = [];

  const canSend = () => {
    const now = Date.now();
    while (sentAt.length && now - sentAt[0] > WINDOW_MS) sentAt.shift();
    if (sentAt.length >= MAX_MESSAGES) return false;
    sentAt.push(now);
    return true;
  };

  /*---------------------------- Join -----------------------------------------*/
  socket.on("conversation:join", async (rawId: string) => {
    try {
      const parsed = ConversationIdSchema.safeParse(rawId);
      if (!parsed.success) return emitChatError(socket, "Invalid conversation ID");
      const conversationId = parsed.data;

      const conversation = await getUserConversation(conversationId, userId);
      if (!conversation) return emitChatError(socket, "Conversation not found");
      if (conversation.status !== "ACTIVE") return emitChatError(socket, "Conversation is closed");

      socket.join(getConversationRoom(conversationId));
      logger.info(`[CHAT] User ${userId} joined conversation ${conversationId}`);
    } catch (error) {
      logger.error({ err: error }, "[CHAT] Join conversation error");
      emitChatError(socket, "Unable to join conversation");
    }
  });

  /* ------------------------- Leave -----------------------------------*/
  socket.on("conversation:leave", (rawId: unknown) => {
    const parsed = ConversationIdSchema.safeParse(rawId);
    if (!parsed.success) return;
    socket.leave(getConversationRoom(parsed.data));

    logger.info(`[CHAT] User ${userId} left conversation ${parsed.data}`);
  });

  /* --------------------------- Send ----------------------------------*/
  socket.on("message:send", async (payload: unknown) => {
    try {
      if (!canSend()) return emitChatError(socket, "You are sending messages too fast");

      const parsed = SendMessageSchema.safeParse(payload);
      if (!parsed.success) return emitChatError(socket, "Invalid message data");
      const { conversationId, content } = parsed.data;

      //Check conversation
      const conversation = await getUserConversation(conversationId, userId);
      if (!conversation) return emitChatError(socket, "Conversation not found");
      if (conversation.status !== "ACTIVE") return emitChatError(socket, "Conversation is closed");

      //Find recipent
      const recipientId = conversation.ownerId === userId ? conversation.brokerId : conversation.ownerId;

      const message = await prisma.$transaction(async (tx) => {
        const newMessage = await tx.message.create({
          data: {
            conversationId,
            senderId: userId,
            content,
            isRead: false,
          },
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            content: true,
            isRead: true,
            createdAt: true,
          },
        });

        await tx.conversation.update({
          where: {
            id: conversationId,
          },
          data: {
            lastMessageAt: newMessage.createdAt,
          },
        });

        return newMessage;
      });

      //Socket instance
      const io = getIO();

      //send message to conversation
      io.to(getConversationRoom(conversationId)).emit("message:new", message);

      //Notify recipient directly
      io.to(getUserRoom(recipientId)).except(getConversationRoom(conversationId)).emit("message:notification", {
        conversationId,
        messageId: message.id,
        senderId: userId,
        content: message.content,
        createdAt: message.createdAt,
      });

      logger.info(`[CHAT] Message ${message.id} sent by ${userId} in conversation ${conversationId}`);
    } catch (error) {
      logger.error(`[CHAT] Send message error: ${String(error)}`);
      emitChatError(socket, "Unable to send message");
    }
  });

  /*------------------------------------ READ ------------------------------*/
  socket.on("conversation:read", async (rawId: unknown) => {
    try {
      const parsed = ConversationIdSchema.safeParse(rawId);
      if (!parsed.success) return emitChatError(socket, "Invalid conversation ID");
      const conversationId = parsed.data;

      const conversation = await getUserConversation(conversationId, userId);
      if (!conversation) return emitChatError(socket, "Conversation not found");

      await prisma.message.updateMany({
        where: {
          conversationId,
          senderId: {
            not: userId,
          },
          isRead: false,
        },
        data: {
          isRead: true,
        },
      });

      getIO().to(getConversationRoom(conversationId)).to(getUserRoom(userId)).emit("conversation:read", {
        conversationId,
        readerId: userId,
      });

      logger.info(`[CHAT] User ${userId} read conversation ${conversationId}`);
    } catch (error) {
      logger.error(`[CHAT] Mark messages as read error: ${String(error)}`);

      emitChatError(socket, "Unable to mark messages as read");
    }
  });
};

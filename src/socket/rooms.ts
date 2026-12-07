export const rooms = {
  admin: "admin-room",
  user: (userId: string | null) => `user:${userId}`,
  conversation: (conversationId: string) => `conversation:${conversationId}`,
} as const;

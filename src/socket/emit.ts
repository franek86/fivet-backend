import { getIO } from "../services/socket.service";
import { ServerEvents } from "./events";

export function emitToRoom<K extends keyof ServerEvents>(room: string, event: K, payload: ServerEvents[K], except?: string) {
  try {
    const target = getIO().to(room);
    (except ? target.except(except) : target).emit(event, payload);
  } catch (err) {
    console.error(`[socket] emit "${event}" failed`, err);
  }
}

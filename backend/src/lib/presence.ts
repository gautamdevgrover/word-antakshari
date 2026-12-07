const socketsByUser = new Map<string, Set<string>>();
const roomBySocket = new Map<string, string | null>();

export function registerUserSocket(userId: string, socketId: string): void {
  let set = socketsByUser.get(userId);
  if (!set) {
    set = new Set<string>();
    socketsByUser.set(userId, set);
  }
  set.add(socketId);
  if (!roomBySocket.has(socketId)) {
    roomBySocket.set(socketId, null);
  }
}

export function setSocketRoom(socketId: string, roomCode: string | null): void {
  roomBySocket.set(socketId, roomCode);
}

export function unregisterUserSocket(userId: string, socketId: string): void {
  const set = socketsByUser.get(userId);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) {
      socketsByUser.delete(userId);
    }
  }
  roomBySocket.delete(socketId);
}

export function getUserActiveSockets(userId: string): string[] {
  const set = socketsByUser.get(userId);
  return set ? Array.from(set) : [];
}

export function getUserPresence(userId: string): { online: boolean; roomCode: string | null } {
  const set = socketsByUser.get(userId);
  if (!set || set.size === 0) {
    return { online: false, roomCode: null };
  }
  for (const sid of set) {
    const rc = roomBySocket.get(sid);
    if (rc) {
      return { online: true, roomCode: rc };
    }
  }
  return { online: true, roomCode: null };
}

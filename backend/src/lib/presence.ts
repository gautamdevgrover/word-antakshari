const socketsByUser = new Map<string, Set<string>>();
const roomBySocket = new Map<string, string | null>();
const spectatorsByRoom = new Map<string, Set<string>>();
const spectatingRoomBySocket = new Map<string, string>();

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

export function addSpectator(roomCode: string, socketId: string): string[] {
  const code = roomCode.trim().toUpperCase();
  const changedRooms: string[] = [];

  const prev = spectatingRoomBySocket.get(socketId);
  if (prev && prev !== code) {
    const prevSet = spectatorsByRoom.get(prev);
    prevSet?.delete(socketId);
    if (prevSet && prevSet.size === 0) {
      spectatorsByRoom.delete(prev);
    }
    changedRooms.push(prev);
  }

  let set = spectatorsByRoom.get(code);
  if (!set) {
    set = new Set<string>();
    spectatorsByRoom.set(code, set);
  }
  set.add(socketId);
  spectatingRoomBySocket.set(socketId, code);
  changedRooms.push(code);

  return changedRooms;
}

export function removeSpectator(socketId: string): string | null {
  const prev = spectatingRoomBySocket.get(socketId);
  if (!prev) return null;

  spectatingRoomBySocket.delete(socketId);
  const set = spectatorsByRoom.get(prev);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) {
      spectatorsByRoom.delete(prev);
    }
  }
  return prev;
}

export function getRoomSpectatorCount(roomCode: string): number {
  const set = spectatorsByRoom.get(roomCode.trim().toUpperCase());
  return set ? set.size : 0;
}

export function clearRoomSpectators(roomCode: string): void {
  const code = roomCode.trim().toUpperCase();
  const set = spectatorsByRoom.get(code);
  if (!set) return;
  for (const sid of set) {
    spectatingRoomBySocket.delete(sid);
  }
  spectatorsByRoom.delete(code);
}

import type { SpectatorSummary } from "./types.js";

const socketsByUser = new Map<string, Set<string>>();
const roomBySocket = new Map<string, string | null>();
const spectatorsByRoom = new Map<string, Map<string, SpectatorSummary>>();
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

export function unregisterUserSocket(userId: string, socketId: string): boolean {
  const set = socketsByUser.get(userId);
  let becameOffline = false;
  if (set) {
    set.delete(socketId);
    if (set.size === 0) {
      socketsByUser.delete(userId);
      becameOffline = true;
    }
  }
  roomBySocket.delete(socketId);
  return becameOffline;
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

export function getOnlineUserCount(): number {
  return socketsByUser.size;
}

export function addSpectator(
  roomCode: string,
  socketId: string,
  info: SpectatorSummary
): string[] {
  const code = roomCode.trim().toUpperCase();
  const changedRooms: string[] = [];

  const prev = spectatingRoomBySocket.get(socketId);
  if (prev && prev !== code) {
    const prevMap = spectatorsByRoom.get(prev);
    prevMap?.delete(socketId);
    if (prevMap && prevMap.size === 0) {
      spectatorsByRoom.delete(prev);
    }
    changedRooms.push(prev);
  }

  let map = spectatorsByRoom.get(code);
  if (!map) {
    map = new Map<string, SpectatorSummary>();
    spectatorsByRoom.set(code, map);
  }
  map.set(socketId, info);
  spectatingRoomBySocket.set(socketId, code);
  changedRooms.push(code);

  return changedRooms;
}

export function removeSpectator(socketId: string): string | null {
  const prev = spectatingRoomBySocket.get(socketId);
  if (!prev) return null;

  spectatingRoomBySocket.delete(socketId);
  const map = spectatorsByRoom.get(prev);
  if (map) {
    map.delete(socketId);
    if (map.size === 0) {
      spectatorsByRoom.delete(prev);
    }
  }
  return prev;
}

export function getRoomSpectators(roomCode: string): SpectatorSummary[] {
  const map = spectatorsByRoom.get(roomCode.trim().toUpperCase());
  if (!map || map.size === 0) return [];
  const uniqueByUser = new Map<string, SpectatorSummary>();
  for (const spec of map.values()) {
    uniqueByUser.set(spec.userId, spec);
  }
  return Array.from(uniqueByUser.values());
}

export function getRoomSpectatorCount(roomCode: string): number {
  return getRoomSpectators(roomCode).length;
}

export function getSpectatorForSocket(
  socketId: string,
  roomCode: string
): SpectatorSummary | null {
  const code = roomCode.trim().toUpperCase();
  if (spectatingRoomBySocket.get(socketId) !== code) return null;
  return spectatorsByRoom.get(code)?.get(socketId) ?? null;
}

export function clearRoomSpectators(roomCode: string): void {
  const code = roomCode.trim().toUpperCase();
  const map = spectatorsByRoom.get(code);
  if (!map) return;
  for (const sid of map.keys()) {
    spectatingRoomBySocket.delete(sid);
  }
  spectatorsByRoom.delete(code);
}

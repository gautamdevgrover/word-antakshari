import { getRoomSpectatorCount, getUserPresence } from "./presence.js";
import { redis } from "./services.js";
import type { LiveMatchSummary, RoomState, RoomStatus } from "./types.js";

const ROOM_TTL_SECONDS = 7200; // 2 hours
const LIVE_ROOMS_KEY = "rooms:live";

function roomKey(roomCode: string): string {
  return `room:${roomCode.toUpperCase()}`;
}

function wordsKey(roomCode: string): string {
  return `room:${roomCode.toUpperCase()}:words`;
}

function socketKey(socketId: string): string {
  return `socket:${socketId}`;
}

function tokenKey(roomCode: string, playerId: string): string {
  return `room:${roomCode.toUpperCase()}:token:${playerId}`;
}

export async function saveRoomState(room: RoomState): Promise<void> {
  const code = room.roomCode.toUpperCase();
  const key = roomKey(code);
  await redis.set(key, JSON.stringify(room), { EX: ROOM_TTL_SECONDS });
  if (room.status === "active") {
    await redis.sAdd(LIVE_ROOMS_KEY, code);
  } else {
    await redis.sRem(LIVE_ROOMS_KEY, code);
  }
}

export async function getRoomState(roomCode: string): Promise<RoomState | null> {
  const key = roomKey(roomCode);
  const data = await redis.get(key);
  if (!data) return null;
  try {
    return JSON.parse(data) as RoomState;
  } catch {
    return null;
  }
}

export async function deleteRoom(roomCode: string): Promise<void> {
  const code = roomCode.toUpperCase();
  await Promise.all([
    redis.del(roomKey(code)),
    redis.del(wordsKey(code)),
    redis.sRem(LIVE_ROOMS_KEY, code),
  ]);
}

export async function addUsedWord(roomCode: string, word: string): Promise<void> {
  const key = wordsKey(roomCode);
  await redis.sAdd(key, word.toLowerCase());
  await redis.expire(key, ROOM_TTL_SECONDS);
}

export async function getUsedWords(roomCode: string): Promise<string[]> {
  const key = wordsKey(roomCode);
  return await redis.sMembers(key);
}

export async function clearUsedWords(roomCode: string): Promise<void> {
  await redis.del(wordsKey(roomCode));
}

export async function associateSocket(
  socketId: string,
  roomCode: string,
  playerId: string
): Promise<void> {
  const payload = JSON.stringify({ roomCode: roomCode.toUpperCase(), playerId });
  await redis.set(socketKey(socketId), payload, { EX: ROOM_TTL_SECONDS });
}

export async function getSocketAssociation(
  socketId: string
): Promise<{ roomCode: string; playerId: string } | null> {
  const data = await redis.get(socketKey(socketId));
  if (!data) return null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

export async function removeSocketAssociation(socketId: string): Promise<void> {
  await redis.del(socketKey(socketId));
}

export async function savePlayerReconnectToken(
  roomCode: string,
  playerId: string,
  token: string
): Promise<void> {
  await redis.set(tokenKey(roomCode, playerId), token, { EX: ROOM_TTL_SECONDS });
}

export async function verifyPlayerReconnectToken(
  roomCode: string,
  playerId: string,
  token: string
): Promise<boolean> {
  if (!token) return false;
  const saved = await redis.get(tokenKey(roomCode, playerId));
  return Boolean(saved && saved === token);
}

export async function resolveUserLivePresence(userId: string): Promise<{
  online: boolean;
  roomCode: string | null;
  roomStatus: RoomStatus | null;
}> {
  const base = getUserPresence(userId);
  if (!base.roomCode) {
    return { online: base.online, roomCode: null, roomStatus: null };
  }
  const room = await getRoomState(base.roomCode);
  if (!room || room.status === "game_over") {
    return { online: base.online, roomCode: null, roomStatus: null };
  }
  return {
    online: base.online,
    roomCode: room.roomCode,
    roomStatus: room.status,
  };
}

export async function getLiveMatchSummaries(): Promise<LiveMatchSummary[]> {
  const codes = await redis.sMembers(LIVE_ROOMS_KEY);
  if (codes.length === 0) return [];

  const rooms = await Promise.all(codes.map((c) => getRoomState(c)));
  const staleCodes: string[] = [];
  const now = Date.now();
  const summaries: LiveMatchSummary[] = [];

  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]!;
    const room = rooms[i];
    const hasConnectedHuman = Boolean(
      room?.players.some((p) => !p.isBot && !p.forfeited && p.connected)
    );
    const expiredClock = Boolean(room?.matchEndsAt && room.matchEndsAt <= now - 2000);

    if (!room || room.status !== "active" || !hasConnectedHuman || expiredClock) {
      staleCodes.push(code);
      continue;
    }

    summaries.push({
      roomCode: room.roomCode,
      isSoloBot: Boolean(room.isSoloBot),
      botDifficulty: room.botDifficulty,
      maxPlayers: room.maxPlayers,
      matchDurationSeconds: room.matchDurationSeconds,
      matchEndsAt: room.matchEndsAt,
      wordCount: room.wordChain.length,
      spectatorCount: getRoomSpectatorCount(room.roomCode),
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        username: p.username ?? null,
        avatarColor: p.avatarColor,
        avatarEmoji: p.avatarEmoji ?? null,
        avatarUrl: p.avatarUrl ?? null,
        score: p.score,
        isBot: p.isBot,
        forfeited: p.forfeited,
        connected: p.connected,
      })),
    });
  }

  if (staleCodes.length > 0) {
    await redis.sRem(LIVE_ROOMS_KEY, staleCodes).catch(() => {});
  }

  summaries.sort((a, b) => {
    if (b.spectatorCount !== a.spectatorCount) return b.spectatorCount - a.spectatorCount;
    if (b.wordCount !== a.wordCount) return b.wordCount - a.wordCount;
    return (b.matchEndsAt || 0) - (a.matchEndsAt || 0);
  });

  return summaries;
}

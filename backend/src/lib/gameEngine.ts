import { randomUUID } from "node:crypto";
import { validateWord } from "./dictionary.js";
import {
  saveRoomState,
  getRoomState,
  addUsedWord,
  getUsedWords,
  clearUsedWords,
  associateSocket,
  getSocketAssociation,
} from "./gameState.js";
import { persistMatchResult } from "./matchPersistence.js";
import type { MatchDurationSeconds, MatchEndReason, Player, RoomState } from "./types.js";

const CODE_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_TURN_SECONDS = 30;
const DEFAULT_MATCH_SECONDS: MatchDurationSeconds = 300; // 5 minutes
const ALLOWED_MATCH_DURATIONS = new Set<number>([180, 300, 600]);
const TURN_TIMEOUT_BONUS = 5;

const turnTimers = new Map<string, NodeJS.Timeout>();
const matchTimers = new Map<string, NodeJS.Timeout>();

export function normalizeMatchDuration(seconds?: number): MatchDurationSeconds {
  if (typeof seconds === "number" && ALLOWED_MATCH_DURATIONS.has(seconds)) {
    return seconds as MatchDurationSeconds;
  }
  return DEFAULT_MATCH_SECONDS;
}

export function clearTurnTimer(roomCode: string): void {
  const code = roomCode.toUpperCase();
  const existing = turnTimers.get(code);
  if (existing) {
    clearTimeout(existing);
    turnTimers.delete(code);
  }
}

export function clearMatchTimer(roomCode: string): void {
  const code = roomCode.toUpperCase();
  const existing = matchTimers.get(code);
  if (existing) {
    clearTimeout(existing);
    matchTimers.delete(code);
  }
}

export function clearAllRoomTimers(roomCode: string): void {
  clearTurnTimer(roomCode);
  clearMatchTimer(roomCode);
}

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < 5; i++) {
    const idx = Math.floor(Math.random() * CODE_CHARACTERS.length);
    code += CODE_CHARACTERS[idx];
  }
  return code;
}

export async function createRoom(
  playerName: string,
  socketId: string,
  matchDurationSeconds?: number
): Promise<{ room: RoomState; player: Player }> {
  const roomCode = generateRoomCode();
  const playerId = randomUUID();
  const cleanName = playerName.trim() || "Player 1";
  const matchDuration = normalizeMatchDuration(matchDurationSeconds);

  const hostPlayer: Player = {
    id: playerId,
    name: cleanName,
    socketId,
    score: 0,
    roundsWon: 0,
    connected: true,
  };

  const room: RoomState = {
    roomCode,
    hostId: playerId,
    status: "waiting",
    players: [hostPlayer],
    currentRound: 1,
    totalRounds: 1,
    targetWins: 1,
    currentTurnPlayerId: null,
    requiredLetter: null,
    lastWord: null,
    turnExpiresAt: null,
    matchDurationSeconds: matchDuration,
    matchEndsAt: null,
    readyPlayerIds: [],
    turnDurationSeconds: DEFAULT_TURN_SECONDS,
    roundHistory: [],
    wordChain: [],
    lastEvent: null,
  };

  await saveRoomState(room);
  await associateSocket(socketId, roomCode, playerId);

  return { room, player: hostPlayer };
}

export async function updateMatchDuration(
  roomCode: string,
  socketId: string,
  matchDurationSeconds: number
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }
  if (room.status !== "waiting") {
    throw new Error("Cannot change duration after the match has started.");
  }

  const requester = room.players.find((p) => p.socketId === socketId);
  if (!requester || requester.id !== room.hostId) {
    throw new Error("Only the host can change the match duration.");
  }

  room.matchDurationSeconds = normalizeMatchDuration(matchDurationSeconds);
  await saveRoomState(room);
  return room;
}

export async function joinRoom(
  roomCode: string,
  playerName: string,
  socketId: string
): Promise<{ room: RoomState; player: Player }> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }

  const cleanName = playerName.trim() || "Player 2";

  // Check if a disconnected player is re-joining
  const existingPlayer = room.players.find(
    (p) => p.name.toLowerCase() === cleanName.toLowerCase()
  );

  if (existingPlayer) {
    if (!existingPlayer.connected) {
      existingPlayer.socketId = socketId;
      existingPlayer.connected = true;
      await saveRoomState(room);
      await associateSocket(socketId, code, existingPlayer.id);
      return { room, player: existingPlayer };
    }
    throw new Error(`Name "${cleanName}" is already taken in this room. Please use another name.`);
  }

  if (room.players.length >= 2) {
    throw new Error("This room is already full (2 players maximum).");
  }

  const newPlayer: Player = {
    id: randomUUID(),
    name: cleanName,
    socketId,
    score: 0,
    roundsWon: 0,
    connected: true,
  };

  room.players.push(newPlayer);
  await saveRoomState(room);
  await associateSocket(socketId, code, newPlayer.id);

  return { room, player: newPlayer };
}

export async function rejoinRoom(
  roomCode: string,
  playerId: string,
  socketId: string
): Promise<{ room: RoomState; player: Player } | null> {
  if (!roomCode || !playerId) return null;
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) return null;

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return null;

  player.socketId = socketId;
  player.connected = true;
  await saveRoomState(room);
  await associateSocket(socketId, code, player.id);

  return { room, player };
}

function startActiveClock(
  room: RoomState,
  onRoomUpdated: (room: RoomState) => void
): void {
  const code = room.roomCode;
  const now = Date.now();
  const matchDurationMs = room.matchDurationSeconds * 1000;
  const turnDurationMs = Math.min(room.turnDurationSeconds * 1000, matchDurationMs);

  room.status = "active";
  room.currentRound = 1;
  room.players.forEach((p) => {
    p.score = 0;
    p.roundsWon = 0;
  });
  room.roundHistory = [];
  room.wordChain = [];
  room.lastEvent = null;
  room.drawOfferBy = null;
  room.endReason = null;
  room.winnerId = null;
  room.readyPlayerIds = [];

  const firstPlayer = room.players[0];
  if (!firstPlayer) {
    throw new Error("No players in room.");
  }

  room.currentTurnPlayerId = firstPlayer.id;
  room.requiredLetter = null;
  room.lastWord = null;
  room.matchEndsAt = now + matchDurationMs;
  room.turnExpiresAt = now + turnDurationMs;

  scheduleMatchTimeout(code, matchDurationMs, onRoomUpdated);
  scheduleTurnTimeout(code, turnDurationMs, onRoomUpdated);
}

export async function startMatch(
  roomCode: string,
  _socketId: string,
  onRoomUpdated: (room: RoomState) => void
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }

  if (room.players.length < 2) {
    throw new Error("Waiting for a second player to join before starting!");
  }

  clearAllRoomTimers(code);
  await clearUsedWords(code);

  startActiveClock(room, onRoomUpdated);
  await saveRoomState(room);

  return room;
}

export async function submitWord(
  roomCode: string,
  socketId: string,
  rawWord: string,
  onRoomUpdated: (room: RoomState) => void
): Promise<{
  room: RoomState;
  acceptedWord: string;
  score: number;
  nextLetter: string;
  submittingPlayer: Player;
}> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }

  if (room.status !== "active") {
    throw new Error("Game is not currently active.");
  }

  const now = Date.now();
  if (room.matchEndsAt && now > room.matchEndsAt + 1000) {
    throw new Error("Match time has ended!");
  }

  const player = room.players.find((p) => p.socketId === socketId);
  if (!player) {
    throw new Error("You are not part of this room.");
  }

  if (room.currentTurnPlayerId !== player.id) {
    throw new Error("It's not your turn right now!");
  }

  // Allow 1.5s grace for network latency
  if (room.turnExpiresAt && now > room.turnExpiresAt + 1500) {
    throw new Error("Time expired before your submission reached the server!");
  }

  const usedWords = await getUsedWords(code);
  const validation = validateWord(rawWord, room.requiredLetter, usedWords);

  if (!validation.valid) {
    throw new Error(validation.error || "Invalid word.");
  }

  clearTurnTimer(code);

  const acceptedWord = validation.word!;
  const score = validation.score!;
  const nextLetter = validation.nextLetter!;

  await addUsedWord(code, acceptedWord);

  player.score += score;
  room.lastWord = acceptedWord;
  room.requiredLetter = nextLetter;
  room.lastEvent = null;
  room.drawOfferBy = null;
  room.wordChain.push({
    word: acceptedWord,
    playerId: player.id,
    playerName: player.name,
    score,
    timestamp: now,
  });

  // Switch turn to opponent
  const opponent = room.players.find((p) => p.id !== player.id)!;
  room.currentTurnPlayerId = opponent.id;

  const remainingMatchMs = room.matchEndsAt ? Math.max(500, room.matchEndsAt - now) : room.turnDurationSeconds * 1000;
  const nextTurnMs = Math.min(room.turnDurationSeconds * 1000, remainingMatchMs);
  room.turnExpiresAt = now + nextTurnMs;

  await saveRoomState(room);
  scheduleTurnTimeout(code, nextTurnMs, onRoomUpdated);

  return {
    room,
    acceptedWord,
    score,
    nextLetter,
    submittingPlayer: player,
  };
}

export function scheduleTurnTimeout(
  roomCode: string,
  durationMs: number,
  onRoomUpdated: (room: RoomState) => void
): void {
  clearTurnTimer(roomCode);
  const timer = setTimeout(async () => {
    try {
      const updatedRoom = await handleTurnTimeout(roomCode, onRoomUpdated);
      if (updatedRoom) {
        onRoomUpdated(updatedRoom);
      }
    } catch (err) {
      console.error(`Error handling turn timeout for room ${roomCode}:`, err);
    }
  }, durationMs);

  turnTimers.set(roomCode.toUpperCase(), timer);
}

export function scheduleMatchTimeout(
  roomCode: string,
  durationMs: number,
  onRoomUpdated: (room: RoomState) => void
): void {
  clearMatchTimer(roomCode);
  const timer = setTimeout(async () => {
    try {
      const updatedRoom = await handleMatchTimeout(roomCode);
      if (updatedRoom) {
        onRoomUpdated(updatedRoom);
      }
    } catch (err) {
      console.error(`Error handling match timeout for room ${roomCode}:`, err);
    }
  }, durationMs);

  matchTimers.set(roomCode.toUpperCase(), timer);
}

export async function handleTurnTimeout(
  roomCode: string,
  onRoomUpdated?: (room: RoomState) => void
): Promise<RoomState | null> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room || room.status !== "active") return null;

  clearTurnTimer(code);

  const now = Date.now();
  if (room.matchEndsAt && now >= room.matchEndsAt - 200) {
    return await handleMatchTimeout(code);
  }

  const timedOutPlayer = room.players.find((p) => p.id === room.currentTurnPlayerId);
  const opponent = room.players.find((p) => p.id !== room.currentTurnPlayerId);

  if (!timedOutPlayer || !opponent) return null;

  // Award opponent a bonus so stalling isn't rewarding, and pass turn with a fresh chain
  opponent.score += TURN_TIMEOUT_BONUS;
  room.currentTurnPlayerId = opponent.id;
  room.requiredLetter = null;
  room.lastWord = null;
  room.lastEvent = {
    type: "turn_timeout",
    message: `${timedOutPlayer.name} ran out of time! +${TURN_TIMEOUT_BONUS} pts to ${opponent.name}`,
    timestamp: now,
  };

  const remainingMatchMs = room.matchEndsAt ? Math.max(500, room.matchEndsAt - now) : room.turnDurationSeconds * 1000;
  const nextTurnMs = Math.min(room.turnDurationSeconds * 1000, remainingMatchMs);
  room.turnExpiresAt = now + nextTurnMs;

  await saveRoomState(room);

  if (onRoomUpdated) {
    scheduleTurnTimeout(code, nextTurnMs, onRoomUpdated);
  }

  return room;
}

async function finalizeMatch(
  room: RoomState,
  opts: {
    endReason: MatchEndReason;
    winnerId: string | null;
    winnerName: string;
    reason: string;
    eventMessage: string;
  }
): Promise<RoomState> {
  clearAllRoomTimers(room.roomCode);

  room.status = "game_over";
  room.turnExpiresAt = null;
  room.matchEndsAt = null;
  room.currentTurnPlayerId = null;
  room.drawOfferBy = null;
  room.endReason = opts.endReason;
  room.winnerId = opts.winnerId;
  room.readyPlayerIds = [];
  room.lastEvent = {
    type: "match_end",
    message: opts.eventMessage,
    timestamp: Date.now(),
  };
  room.roundHistory = [
    {
      roundNumber: 1,
      winnerId: opts.winnerId || "",
      winnerName: opts.winnerName,
      reason: opts.reason,
      wordCount: room.wordChain.length,
    },
  ];

  await saveRoomState(room);
  await persistMatchResult(room);
  return room;
}

export async function handleMatchTimeout(roomCode: string): Promise<RoomState | null> {
  const code = roomCode.trim().toUpperCase();
  clearAllRoomTimers(code);

  const room = await getRoomState(code);
  if (!room || room.status !== "active") return null;

  const p1 = room.players[0];
  const p2 = room.players[1];
  if (!p1 || !p2) return null;

  let winnerId: string | null = null;
  let winnerName = "Tie";
  if (p1.score > p2.score) {
    winnerId = p1.id;
    winnerName = p1.name;
    p1.roundsWon = 1;
  } else if (p2.score > p1.score) {
    winnerId = p2.id;
    winnerName = p2.name;
    p2.roundsWon = 1;
  }

  const minutes = Math.round(room.matchDurationSeconds / 60);
  return finalizeMatch(room, {
    endReason: "timeout",
    winnerId,
    winnerName,
    reason:
      winnerName === "Tie"
        ? `${minutes}-minute match ended in a tie (${p1.score}–${p2.score} pts)!`
        : `${winnerName} scored higher in the ${minutes}-minute match!`,
    eventMessage: `${minutes}-minute match finished!`,
  });
}

export async function offerDraw(roomCode: string, socketId: string): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) throw new Error(`Room "${code}" not found.`);
  if (room.status !== "active") throw new Error("Match is not currently active.");

  const player = room.players.find((p) => p.socketId === socketId);
  if (!player) throw new Error("You are not part of this room.");

  if (room.drawOfferBy === player.id) {
    throw new Error("You already offered a draw.");
  }
  if (room.drawOfferBy && room.drawOfferBy !== player.id) {
    throw new Error("Opponent already offered a draw.");
  }

  room.drawOfferBy = player.id;
  await saveRoomState(room);
  return room;
}

export async function respondDraw(
  roomCode: string,
  socketId: string,
  accept: boolean
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) throw new Error(`Room "${code}" not found.`);
  if (room.status !== "active") throw new Error("Match is not currently active.");

  const player = room.players.find((p) => p.socketId === socketId);
  if (!player) throw new Error("You are not part of this room.");

  if (!room.drawOfferBy || room.drawOfferBy === player.id) {
    throw new Error("No incoming draw offer to respond to.");
  }

  if (!accept) {
    room.drawOfferBy = null;
    room.lastEvent = {
      type: "draw_declined",
      message: `${player.name} declined the draw offer.`,
      timestamp: Date.now(),
    };
    await saveRoomState(room);
    return room;
  }

  return finalizeMatch(room, {
    endReason: "draw_agreed",
    winnerId: null,
    winnerName: "Tie",
    reason: `Match ended in an agreed draw (${room.players[0]?.score ?? 0}–${room.players[1]?.score ?? 0} pts).`,
    eventMessage: "Match ended in an agreed draw!",
  });
}

export async function quitMatch(roomCode: string, socketId: string): Promise<RoomState | null> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) return null;

  const player = room.players.find((p) => p.socketId === socketId);
  if (!player) return null;

  if (room.status === "waiting") {
    room.players = room.players.filter((p) => p.id !== player.id);
    if (room.players.length > 0 && room.hostId === player.id) {
      room.hostId = room.players[0]!.id;
    }
    await saveRoomState(room);
    return room;
  }

  if (room.status !== "active") {
    return room;
  }

  const opponent = room.players.find((p) => p.id !== player.id);
  if (!opponent) {
    clearAllRoomTimers(code);
    return room;
  }

  opponent.roundsWon = 1;
  return finalizeMatch(room, {
    endReason: "forfeit",
    winnerId: opponent.id,
    winnerName: opponent.name,
    reason: `${player.name} exited the match. ${opponent.name} wins by forfeit!`,
    eventMessage: `${player.name} exited — ${opponent.name} wins!`,
  });
}

export async function restartMatch(
  roomCode: string,
  onRoomUpdated: (room: RoomState) => void
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) throw new Error(`Room "${code}" not found.`);

  clearAllRoomTimers(code);
  await clearUsedWords(code);

  startActiveClock(room, onRoomUpdated);
  await saveRoomState(room);

  return room;
}

export async function handleDisconnect(socketId: string): Promise<RoomState | null> {
  const assoc = await getSocketAssociation(socketId);
  if (!assoc) return null;

  const room = await getRoomState(assoc.roomCode);
  if (!room) return null;

  const player = room.players.find((p) => p.id === assoc.playerId);
  if (player && player.socketId === socketId) {
    player.connected = false;
    await saveRoomState(room);
  }

  return room;
}

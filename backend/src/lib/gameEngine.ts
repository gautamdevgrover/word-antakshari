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
  savePlayerReconnectToken,
  verifyPlayerReconnectToken,
} from "./gameState.js";
import { persistMatchResult } from "./matchPersistence.js";
import type {
  BotDifficulty,
  MatchDurationSeconds,
  MatchEndReason,
  MaxPlayersOption,
  Player,
  RoomState,
} from "./types.js";

const CODE_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_TURN_SECONDS = 30;
const DEFAULT_MATCH_SECONDS: MatchDurationSeconds = 300; // 5 minutes
const DEFAULT_MAX_PLAYERS: MaxPlayersOption = 2;
const ALLOWED_MATCH_DURATIONS = new Set<number>([180, 300, 600]);
const ALLOWED_MAX_PLAYERS = new Set<number>([2, 3, 4]);
const TURN_TIMEOUT_BONUS = 5;
const TURN_TIMEOUT_MULTI_BONUS = 2;
const SPEED_BONUS_WINDOW_MS = 5300; // 5s + brief network grace
const SPEED_BONUS_POINTS = 4;
const MAX_TAB_STRIKES = 2;
const TAB_STRIKE_DEDUPE_MS = 2500;
const TAB_OFFTURN_PENALTY = 3;
const MAX_WRONG_ATTEMPTS_PER_TURN = 6;

const turnTimers = new Map<string, NodeJS.Timeout>();
const matchTimers = new Map<string, NodeJS.Timeout>();
const wrongAttemptsByTurn = new Map<string, number>();

export function normalizeMatchDuration(seconds?: number): MatchDurationSeconds {
  if (typeof seconds === "number" && ALLOWED_MATCH_DURATIONS.has(seconds)) {
    return seconds as MatchDurationSeconds;
  }
  return DEFAULT_MATCH_SECONDS;
}

export function normalizeMaxPlayers(maxPlayers?: number): MaxPlayersOption {
  if (typeof maxPlayers === "number" && ALLOWED_MAX_PLAYERS.has(maxPlayers)) {
    return maxPlayers as MaxPlayersOption;
  }
  return DEFAULT_MAX_PLAYERS;
}

export function normalizeBotDifficulty(difficulty?: string): BotDifficulty {
  if (difficulty === "easy" || difficulty === "medium" || difficulty === "hard") {
    return difficulty;
  }
  return "medium";
}

function getActivePlayers(room: RoomState): Player[] {
  return room.players.filter((p) => !p.forfeited);
}

function getNextActivePlayer(room: RoomState, fromPlayerId: string | null): Player | null {
  const total = room.players.length;
  if (total === 0) return null;
  const startIdx = fromPlayerId ? room.players.findIndex((p) => p.id === fromPlayerId) : -1;
  for (let offset = 1; offset <= total; offset++) {
    const candidate = room.players[(startIdx + offset + total) % total];
    if (candidate && !candidate.forfeited && candidate.id !== fromPlayerId) {
      return candidate;
    }
  }
  return getActivePlayers(room)[0] || null;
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

export interface RoomAuthUser {
  id: string;
  username: string;
  displayName: string;
  avatarColor?: string;
  avatarEmoji?: string | null;
  avatarUrl?: string | null;
}

export async function createRoom(
  playerName: string,
  socketId: string,
  matchDurationSeconds?: number,
  maxPlayers?: number,
  authUser?: RoomAuthUser | null
): Promise<{ room: RoomState; player: Player; reconnectToken: string }> {
  const roomCode = generateRoomCode();
  const playerId = randomUUID();
  const reconnectToken = randomUUID();
  const cleanName = playerName.trim() || authUser?.displayName || "Player 1";
  const matchDuration = normalizeMatchDuration(matchDurationSeconds);
  const normalizedMaxPlayers = normalizeMaxPlayers(maxPlayers);

  const hostPlayer: Player = {
    id: playerId,
    name: cleanName,
    userId: authUser?.id || null,
    username: authUser?.username || null,
    avatarColor: authUser?.avatarColor || "emerald",
    avatarEmoji: authUser?.avatarEmoji ?? null,
    avatarUrl: authUser?.avatarUrl ?? null,
    socketId,
    score: 0,
    roundsWon: 0,
    connected: true,
    forfeited: false,
    tabStrikes: 0,
  };

  const room: RoomState = {
    roomCode,
    hostId: playerId,
    status: "waiting",
    maxPlayers: normalizedMaxPlayers,
    players: [hostPlayer],
    currentRound: 1,
    totalRounds: 1,
    targetWins: 1,
    currentTurnPlayerId: null,
    requiredLetter: null,
    lastWord: null,
    turnStartedAt: null,
    turnExpiresAt: null,
    matchDurationSeconds: matchDuration,
    matchEndsAt: null,
    readyPlayerIds: [],
    turnDurationSeconds: DEFAULT_TURN_SECONDS,
    roundHistory: [],
    wordChain: [],
    lastEvent: null,
    drawOfferBy: null,
    drawAcceptedBy: [],
  };

  await saveRoomState(room);
  await Promise.all([
    associateSocket(socketId, roomCode, playerId),
    savePlayerReconnectToken(roomCode, playerId, reconnectToken),
  ]);

  return { room, player: hostPlayer, reconnectToken };
}

export async function createBotRoom(
  playerName: string,
  socketId: string,
  matchDurationSeconds: number | undefined,
  botDifficulty: string | undefined,
  authUser: RoomAuthUser | null | undefined,
  onRoomUpdated: (room: RoomState) => void
): Promise<{ room: RoomState; player: Player; reconnectToken: string }> {
  const roomCode = generateRoomCode();
  const playerId = randomUUID();
  const botId = randomUUID();
  const reconnectToken = randomUUID();
  const cleanName = playerName.trim() || authUser?.displayName || "Player 1";
  const matchDuration = normalizeMatchDuration(matchDurationSeconds);
  const difficulty = normalizeBotDifficulty(botDifficulty);

  const humanPlayer: Player = {
    id: playerId,
    name: cleanName,
    userId: authUser?.id || null,
    username: authUser?.username || null,
    avatarColor: authUser?.avatarColor || "emerald",
    avatarEmoji: authUser?.avatarEmoji ?? null,
    avatarUrl: authUser?.avatarUrl ?? null,
    socketId,
    score: 0,
    roundsWon: 0,
    connected: true,
    isBot: false,
    forfeited: false,
    tabStrikes: 0,
  };

  const botName =
    difficulty === "easy"
      ? "WordBot 🤖"
      : difficulty === "hard"
      ? "WordBot Pro 🤖"
      : "WordBot 🤖";

  const botPlayer: Player = {
    id: botId,
    name: botName,
    userId: null,
    username: null,
    avatarColor: "emerald",
    avatarEmoji: "🤖",
    avatarUrl: null,
    socketId: `bot:${roomCode}`,
    score: 0,
    roundsWon: 0,
    connected: true,
    isBot: true,
    forfeited: false,
    tabStrikes: 0,
  };

  const room: RoomState = {
    roomCode,
    hostId: playerId,
    status: "waiting",
    maxPlayers: 2,
    isSoloBot: true,
    botDifficulty: difficulty,
    players: [humanPlayer, botPlayer],
    currentRound: 1,
    totalRounds: 1,
    targetWins: 1,
    currentTurnPlayerId: null,
    requiredLetter: null,
    lastWord: null,
    turnStartedAt: null,
    turnExpiresAt: null,
    matchDurationSeconds: matchDuration,
    matchEndsAt: null,
    readyPlayerIds: [],
    turnDurationSeconds: DEFAULT_TURN_SECONDS,
    roundHistory: [],
    wordChain: [],
    lastEvent: null,
    drawOfferBy: null,
    drawAcceptedBy: [],
  };

  clearAllRoomTimers(roomCode);
  await clearUsedWords(roomCode);
  startActiveClock(room, onRoomUpdated);

  await saveRoomState(room);
  await Promise.all([
    associateSocket(socketId, roomCode, playerId),
    savePlayerReconnectToken(roomCode, playerId, reconnectToken),
  ]);

  return { room, player: humanPlayer, reconnectToken };
}

export async function updateMaxPlayers(
  roomCode: string,
  socketId: string,
  maxPlayers: number
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }
  if (room.status !== "waiting") {
    throw new Error("Cannot change player limit after the match has started.");
  }

  const requester = room.players.find((p) => p.socketId === socketId);
  if (!requester || requester.id !== room.hostId) {
    throw new Error("Only the host can change the player limit.");
  }

  const normalized = normalizeMaxPlayers(maxPlayers);
  if (normalized < room.players.length) {
    throw new Error(
      `Already ${room.players.length} players in room — cannot shrink limit to ${normalized}.`
    );
  }

  room.maxPlayers = normalized;
  await saveRoomState(room);
  return room;
}

export async function addBotToRoom(
  roomCode: string,
  socketId: string,
  botDifficulty?: string
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }
  if (room.status !== "waiting") {
    throw new Error("Cannot add a Bot after the match has started.");
  }

  const requester = room.players.find((p) => p.socketId === socketId);
  if (!requester || requester.id !== room.hostId) {
    throw new Error("Only the host can add a Bot.");
  }

  const maxPlayers = room.maxPlayers || 2;
  if (room.players.length >= maxPlayers) {
    throw new Error(`Room is already full (${maxPlayers}/${maxPlayers} players). Increase room size first.`);
  }

  const difficulty = normalizeBotDifficulty(botDifficulty);
  const existingBotCount = room.players.filter((p) => p.isBot).length;
  const botId = randomUUID();
  const baseName = difficulty === "hard" ? "WordBot Pro" : "WordBot";
  const botName = existingBotCount > 0 ? `${baseName} ${existingBotCount + 1} 🤖` : `${baseName} 🤖`;

  room.botDifficulty = difficulty;
  room.players.push({
    id: botId,
    name: botName,
    userId: null,
    username: null,
    avatarColor: "emerald",
    avatarEmoji: "🤖",
    avatarUrl: null,
    socketId: `bot:${code}:${botId}`,
    score: 0,
    roundsWon: 0,
    connected: true,
    isBot: true,
    forfeited: false,
    tabStrikes: 0,
  });

  await saveRoomState(room);
  return room;
}

export async function removeBotFromRoom(
  roomCode: string,
  socketId: string,
  botPlayerId: string
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }
  if (room.status !== "waiting") {
    throw new Error("Cannot remove a Bot after the match has started.");
  }

  const requester = room.players.find((p) => p.socketId === socketId);
  if (!requester || requester.id !== room.hostId) {
    throw new Error("Only the host can remove a Bot.");
  }

  const target = room.players.find((p) => p.id === botPlayerId && p.isBot);
  if (!target) {
    throw new Error("Bot player not found in room.");
  }

  room.players = room.players.filter((p) => p.id !== botPlayerId);
  await saveRoomState(room);
  return room;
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
  socketId: string,
  authUser?: RoomAuthUser | null
): Promise<{ room: RoomState; player: Player; reconnectToken: string }> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }

  const cleanName = playerName.trim() || authUser?.displayName || "Player 2";

  // Check if same authenticated user or disconnected player name is re-joining
  const existingByUser = authUser
    ? room.players.find((p) => p.userId && p.userId === authUser.id)
    : undefined;
  const existingPlayer =
    existingByUser ||
    room.players.find((p) => p.name.toLowerCase() === cleanName.toLowerCase());

  if (existingPlayer) {
    if (!existingPlayer.connected || existingByUser) {
      const reconnectToken = randomUUID();
      existingPlayer.socketId = socketId;
      existingPlayer.connected = true;
      if (authUser) {
        existingPlayer.avatarColor = authUser.avatarColor || existingPlayer.avatarColor;
        existingPlayer.avatarEmoji = authUser.avatarEmoji ?? null;
        existingPlayer.avatarUrl = authUser.avatarUrl ?? null;
      }
      await saveRoomState(room);
      await Promise.all([
        associateSocket(socketId, code, existingPlayer.id),
        savePlayerReconnectToken(code, existingPlayer.id, reconnectToken),
      ]);
      return { room, player: existingPlayer, reconnectToken };
    }
    throw new Error(`Name "${cleanName}" is already taken in this room. Please use another name.`);
  }

  if (room.status !== "waiting") {
    throw new Error("This match has already started.");
  }

  const maxPlayers = room.maxPlayers || 2;
  if (room.players.length >= maxPlayers) {
    throw new Error(`This room is already full (${maxPlayers} players maximum).`);
  }

  const newPlayerId = randomUUID();
  const reconnectToken = randomUUID();
  const newPlayer: Player = {
    id: newPlayerId,
    name: cleanName,
    userId: authUser?.id || null,
    username: authUser?.username || null,
    avatarColor: authUser?.avatarColor || "sky",
    avatarEmoji: authUser?.avatarEmoji ?? null,
    avatarUrl: authUser?.avatarUrl ?? null,
    socketId,
    score: 0,
    roundsWon: 0,
    connected: true,
    forfeited: false,
    tabStrikes: 0,
  };

  room.players.push(newPlayer);
  await saveRoomState(room);
  await Promise.all([
    associateSocket(socketId, code, newPlayer.id),
    savePlayerReconnectToken(code, newPlayer.id, reconnectToken),
  ]);

  return { room, player: newPlayer, reconnectToken };
}

export async function rejoinRoom(
  roomCode: string,
  playerId: string,
  reconnectToken: string,
  socketId: string,
  authUser?: RoomAuthUser | null
): Promise<{ room: RoomState; player: Player } | null> {
  if (!roomCode || !playerId) return null;
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) return null;

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return null;

  const tokenValid = await verifyPlayerReconnectToken(code, playerId, reconnectToken);
  const authMatches = Boolean(authUser && player.userId && player.userId === authUser.id);
  if (!tokenValid && !authMatches) {
    return null;
  }

  player.socketId = socketId;
  player.connected = true;
  if (authUser) {
    player.avatarColor = authUser.avatarColor || player.avatarColor;
    player.avatarEmoji = authUser.avatarEmoji ?? null;
    player.avatarUrl = authUser.avatarUrl ?? null;
  }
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
    p.forfeited = false;
    p.tabStrikes = 0;
    p.lastStrikeAt = undefined;
  });
  room.roundHistory = [];
  room.wordChain = [];
  room.lastEvent = null;
  room.drawOfferBy = null;
  room.drawAcceptedBy = [];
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
  room.turnStartedAt = now;
  room.turnExpiresAt = now + turnDurationMs;

  scheduleMatchTimeout(code, matchDurationMs, onRoomUpdated);
  scheduleTurnTimeout(code, turnDurationMs, onRoomUpdated);
}

function advanceTurnClock(
  room: RoomState,
  nextPlayer: Player,
  now: number,
  onRoomUpdated?: (room: RoomState) => void
): void {
  const remainingMatchMs = room.matchEndsAt
    ? Math.max(500, room.matchEndsAt - now)
    : room.turnDurationSeconds * 1000;
  const nextTurnMs = Math.min(room.turnDurationSeconds * 1000, remainingMatchMs);

  room.currentTurnPlayerId = nextPlayer.id;
  room.turnStartedAt = now;
  room.turnExpiresAt = now + nextTurnMs;

  if (onRoomUpdated) {
    scheduleTurnTimeout(room.roomCode, nextTurnMs, onRoomUpdated);
  }
}

function awardOtherPlayersBonus(
  room: RoomState,
  excludedPlayerId: string,
  nextPlayer: Player
): string {
  const others = getActivePlayers(room).filter((p) => p.id !== excludedPlayerId);
  if (others.length <= 1) {
    nextPlayer.score += TURN_TIMEOUT_BONUS;
    return `+${TURN_TIMEOUT_BONUS} pts to ${nextPlayer.name}`;
  }
  others.forEach((p) => {
    p.score += TURN_TIMEOUT_MULTI_BONUS;
  });
  return `+${TURN_TIMEOUT_MULTI_BONUS} pts to others`;
}

export async function startMatch(
  roomCode: string,
  socketId: string,
  onRoomUpdated: (room: RoomState) => void
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);

  if (!room) {
    throw new Error(`Room "${code}" not found.`);
  }
  if (room.status !== "waiting") {
    throw new Error("Match has already started.");
  }

  const requester = room.players.find((p) => p.socketId === socketId);
  if (!requester || requester.id !== room.hostId) {
    throw new Error("Only the host can start the match.");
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

async function acceptWordForPlayer(
  room: RoomState,
  player: Player,
  rawWord: string,
  now: number,
  onRoomUpdated: (room: RoomState) => void
): Promise<{
  room: RoomState;
  acceptedWord: string;
  score: number;
  speedBonus: number;
  nextLetter: string;
  submittingPlayer: Player;
}> {
  const code = room.roomCode;
  const usedWords = await getUsedWords(code);
  const validation = validateWord(rawWord, room.requiredLetter, usedWords);

  if (!validation.valid) {
    throw new Error(validation.error || "Invalid word.");
  }

  clearTurnTimer(code);

  const acceptedWord = validation.word!;
  const elapsedMs = room.turnStartedAt ? now - room.turnStartedAt : Number.POSITIVE_INFINITY;
  const roomHasBot = Boolean(room.isSoloBot || room.players.some((p) => p.isBot));
  const speedBonus =
    !roomHasBot && elapsedMs >= 0 && elapsedMs <= SPEED_BONUS_WINDOW_MS
      ? SPEED_BONUS_POINTS
      : 0;
  const score = validation.score! + speedBonus;
  const nextLetter = validation.nextLetter!;

  await addUsedWord(code, acceptedWord);

  player.score += score;
  room.lastWord = acceptedWord;
  room.requiredLetter = nextLetter;
  room.lastEvent = null;
  room.drawOfferBy = null;
  room.drawAcceptedBy = [];
  room.wordChain.push({
    word: acceptedWord,
    playerId: player.id,
    playerName: player.name,
    score,
    ...(speedBonus > 0 ? { speedBonus } : {}),
    timestamp: now,
  });

  // Switch turn to next active player in rotation
  const nextPlayer = getNextActivePlayer(room, player.id);
  if (!nextPlayer) {
    throw new Error("No active opponent remaining.");
  }
  advanceTurnClock(room, nextPlayer, now, onRoomUpdated);

  await saveRoomState(room);

  return {
    room,
    acceptedWord,
    score,
    speedBonus,
    nextLetter,
    submittingPlayer: player,
  };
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
  speedBonus: number;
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
  if (player.forfeited) {
    throw new Error("You already exited this match.");
  }

  if (room.currentTurnPlayerId !== player.id) {
    throw new Error("It's not your turn right now!");
  }

  // Allow 1.5s grace for network latency
  if (room.turnExpiresAt && now > room.turnExpiresAt + 1500) {
    throw new Error("Time expired before your submission reached the server!");
  }

  const turnAttemptKey = `${code}:${room.turnStartedAt || 0}:${player.id}`;
  const wrongCount = wrongAttemptsByTurn.get(turnAttemptKey) || 0;
  if (wrongCount >= MAX_WRONG_ATTEMPTS_PER_TURN) {
    throw new Error("Too many wrong guesses this turn! Wait for the next turn.");
  }

  try {
    const result = await acceptWordForPlayer(room, player, rawWord, now, onRoomUpdated);
    wrongAttemptsByTurn.delete(turnAttemptKey);
    return result;
  } catch (err) {
    wrongAttemptsByTurn.set(turnAttemptKey, wrongCount + 1);
    throw err;
  }
}

export async function submitBotWord(
  roomCode: string,
  botPlayerId: string,
  rawWord: string,
  onRoomUpdated: (room: RoomState) => void
): Promise<{
  room: RoomState;
  acceptedWord: string;
  score: number;
  speedBonus: number;
  nextLetter: string;
  submittingPlayer: Player;
} | null> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room || room.status !== "active") return null;

  const now = Date.now();
  if (room.matchEndsAt && now > room.matchEndsAt + 500) return null;

  const roomHasBot = Boolean(room.isSoloBot || room.players.some((p) => p.isBot));
  const botPlayer = room.players.find((p) => p.id === botPlayerId && p.isBot && !p.forfeited);
  if (!roomHasBot || !botPlayer || room.currentTurnPlayerId !== botPlayer.id) return null;

  return acceptWordForPlayer(room, botPlayer, rawWord, now, onRoomUpdated);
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
  const nextPlayer = getNextActivePlayer(room, room.currentTurnPlayerId);
  const otherActivePlayers = getActivePlayers(room).filter((p) => p.id !== timedOutPlayer?.id);

  if (!timedOutPlayer || !nextPlayer || otherActivePlayers.length === 0) return null;

  // Award bonus so stalling isn't rewarding, and pass turn in rotation with a fresh chain
  const bonusMessage = awardOtherPlayersBonus(room, timedOutPlayer.id, nextPlayer);
  room.requiredLetter = null;
  room.lastWord = null;
  room.lastEvent = {
    type: "turn_timeout",
    message: `${timedOutPlayer.name} ran out of time! ${bonusMessage}`,
    timestamp: now,
  };

  advanceTurnClock(room, nextPlayer, now, onRoomUpdated);

  await saveRoomState(room);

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
  room.turnStartedAt = null;
  room.turnExpiresAt = null;
  room.matchEndsAt = null;
  room.currentTurnPlayerId = null;
  room.drawOfferBy = null;
  room.drawAcceptedBy = [];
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

  const activePlayers = getActivePlayers(room);
  const candidates = activePlayers.length > 0 ? activePlayers : room.players;
  if (candidates.length < 2) return null;

  const maxScore = Math.max(...candidates.map((p) => p.score));
  const topScorers = candidates.filter((p) => p.score === maxScore);

  let winnerId: string | null = null;
  let winnerName = "Tie";
  if (topScorers.length === 1 && topScorers[0]) {
    winnerId = topScorers[0].id;
    winnerName = topScorers[0].name;
    topScorers[0].roundsWon = 1;
  }

  const minutes = Math.round(room.matchDurationSeconds / 60);
  return finalizeMatch(room, {
    endReason: "timeout",
    winnerId,
    winnerName,
    reason:
      winnerName === "Tie"
        ? `${minutes}-minute match ended in a tie at ${maxScore} pts!`
        : `${winnerName} scored highest (${maxScore} pts) in the ${minutes}-minute match!`,
    eventMessage: `${minutes}-minute match finished!`,
  });
}

export async function offerDraw(roomCode: string, socketId: string): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) throw new Error(`Room "${code}" not found.`);
  if (room.isSoloBot || room.players.some((p) => p.isBot)) {
    throw new Error("Draws are not available when playing with a Bot.");
  }
  if (room.status !== "active") throw new Error("Match is not currently active.");

  const player = room.players.find((p) => p.socketId === socketId);
  if (!player || player.forfeited) throw new Error("You are not an active player in this room.");

  if (room.drawOfferBy === player.id) {
    throw new Error("You already offered a draw.");
  }
  if (room.drawOfferBy && room.drawOfferBy !== player.id) {
    throw new Error("Another player already offered a draw.");
  }

  room.drawOfferBy = player.id;
  room.drawAcceptedBy = [player.id];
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
  if (!player || player.forfeited) throw new Error("You are not an active player in this room.");

  if (!room.drawOfferBy || room.drawOfferBy === player.id) {
    throw new Error("No incoming draw offer to respond to.");
  }

  if (!accept) {
    room.drawOfferBy = null;
    room.drawAcceptedBy = [];
    room.lastEvent = {
      type: "draw_declined",
      message: `${player.name} declined the draw offer.`,
      timestamp: Date.now(),
    };
    await saveRoomState(room);
    return room;
  }

  const acceptedSet = new Set(room.drawAcceptedBy || [room.drawOfferBy]);
  acceptedSet.add(player.id);
  room.drawAcceptedBy = Array.from(acceptedSet);

  const activePlayers = getActivePlayers(room);
  const allAccepted = activePlayers.every((p) => acceptedSet.has(p.id));
  if (!allAccepted) {
    await saveRoomState(room);
    return room;
  }

  return finalizeMatch(room, {
    endReason: "draw_agreed",
    winnerId: null,
    winnerName: "Tie",
    reason: `Match ended in an agreed draw (${activePlayers.map((p) => `${p.name}: ${p.score}`).join(", ")}).`,
    eventMessage: "Match ended in an agreed draw!",
  });
}

export async function quitMatch(
  roomCode: string,
  socketId: string,
  onRoomUpdated?: (room: RoomState) => void
): Promise<RoomState | null> {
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

  player.forfeited = true;
  player.connected = false;
  if (room.drawOfferBy === player.id) {
    room.drawOfferBy = null;
    room.drawAcceptedBy = [];
  } else if (room.drawAcceptedBy?.length) {
    room.drawAcceptedBy = room.drawAcceptedBy.filter((id) => id !== player.id);
  }

  const remaining = getActivePlayers(room);
  const remainingHumans = remaining.filter((p) => !p.isBot);
  if (remaining.length <= 1 || remainingHumans.length === 0) {
    const winner = [...remaining].sort((a, b) => b.score - a.score)[0];
    if (!winner) {
      clearAllRoomTimers(code);
      return room;
    }
    winner.roundsWon = 1;
    return finalizeMatch(room, {
      endReason: "forfeit",
      winnerId: winner.id,
      winnerName: winner.name,
      reason: `${player.name} exited the match. ${winner.name} wins by forfeit!`,
      eventMessage: `${player.name} exited — ${winner.name} wins!`,
    });
  }

  // 3P/4P match continues among remaining active players
  if (room.hostId === player.id && remaining[0]) {
    room.hostId = remaining[0].id;
  }

  const now = Date.now();
  if (room.currentTurnPlayerId === player.id) {
    clearTurnTimer(code);
    const nextPlayer = getNextActivePlayer(room, player.id) || remaining[0]!;
    room.requiredLetter = null;
    room.lastWord = null;
    advanceTurnClock(room, nextPlayer, now, onRoomUpdated);
  }

  room.lastEvent = {
    type: "player_left",
    message: `${player.name} exited the match.`,
    timestamp: now,
  };
  await saveRoomState(room);
  return room;
}

export async function reportTabViolation(
  roomCode: string,
  socketId: string,
  onRoomUpdated?: (room: RoomState) => void
): Promise<{ room: RoomState; counted: boolean } | null> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room || room.status !== "active" || room.isSoloBot) return null;
  const activeHumansCount = room.players.filter((p) => !p.isBot && !p.forfeited).length;
  if (activeHumansCount <= 1) return null;

  const player = room.players.find((p) => p.socketId === socketId);
  if (!player || player.forfeited) return null;

  const now = Date.now();
  if (player.lastStrikeAt && now - player.lastStrikeAt < TAB_STRIKE_DEDUPE_MS) {
    return { room, counted: false };
  }

  player.lastStrikeAt = now;
  player.tabStrikes = (player.tabStrikes || 0) + 1;

  // Strike 2: Automatic forfeit / disqualification
  if (player.tabStrikes >= MAX_TAB_STRIKES) {
    player.forfeited = true;
    if (room.drawOfferBy === player.id) {
      room.drawOfferBy = null;
      room.drawAcceptedBy = [];
    } else if (room.drawAcceptedBy?.length) {
      room.drawAcceptedBy = room.drawAcceptedBy.filter((id) => id !== player.id);
    }

    const remaining = getActivePlayers(room);
    const remainingHumans = remaining.filter((p) => !p.isBot);
    if (remaining.length <= 1 || remainingHumans.length === 0) {
      const winner = [...remaining].sort((a, b) => b.score - a.score)[0];
      if (!winner) {
        clearAllRoomTimers(code);
        await saveRoomState(room);
        return { room, counted: true };
      }
      winner.roundsWon = 1;
      const finalized = await finalizeMatch(room, {
        endReason: "cheat_forfeit",
        winnerId: winner.id,
        winnerName: winner.name,
        reason: `${player.name} was disqualified (2/2 app-switch strikes). ${winner.name} wins!`,
        eventMessage: `🚫 ${player.name} disqualified (2/2 app switches) — ${winner.name} wins!`,
      });
      return { room: finalized, counted: true };
    }

    // 3P/4P continues for remaining active players
    if (room.hostId === player.id && remaining[0]) {
      room.hostId = remaining[0].id;
    }
    if (room.currentTurnPlayerId === player.id) {
      clearTurnTimer(code);
      const nextPlayer = getNextActivePlayer(room, player.id) || remaining[0]!;
      room.requiredLetter = null;
      room.lastWord = null;
      advanceTurnClock(room, nextPlayer, now, onRoomUpdated);
    }

    room.lastEvent = {
      type: "tab_warning",
      message: `🚫 ${player.name} disqualified (2/2 app switches)!`,
      timestamp: now,
    };
    await saveRoomState(room);
    return { room, counted: true };
  }

  // Strike 1: Live alert + skip turn (if active turn) or -3 pts (if off-turn)
  if (room.currentTurnPlayerId === player.id) {
    clearTurnTimer(code);
    const nextPlayer = getNextActivePlayer(room, player.id);
    if (nextPlayer) {
      const bonusMsg = awardOtherPlayersBonus(room, player.id, nextPlayer);
      room.requiredLetter = null;
      room.lastWord = null;
      advanceTurnClock(room, nextPlayer, now, onRoomUpdated);
      room.lastEvent = {
        type: "tab_warning",
        message: `⚠️ ${player.name} switched apps! Strike 1/2 — turn skipped (${bonusMsg})`,
        timestamp: now,
      };
    }
  } else {
    player.score = Math.max(0, player.score - TAB_OFFTURN_PENALTY);
    room.lastEvent = {
      type: "tab_warning",
      message: `⚠️ ${player.name} switched apps! Strike 1/2 (-${TAB_OFFTURN_PENALTY} pts)`,
      timestamp: now,
    };
  }

  await saveRoomState(room);
  return { room, counted: true };
}

export async function restartMatch(
  roomCode: string,
  socketId: string,
  onRoomUpdated: (room: RoomState) => void
): Promise<RoomState> {
  const code = roomCode.trim().toUpperCase();
  const room = await getRoomState(code);
  if (!room) throw new Error(`Room "${code}" not found.`);
  if (room.status !== "game_over") {
    throw new Error("Can only start a rematch after the match finishes.");
  }

  const requester = room.players.find((p) => p.socketId === socketId);
  if (!requester) {
    throw new Error("Only players in this room can start a rematch.");
  }

  clearAllRoomTimers(code);
  await clearUsedWords(code);

  // Drop players who explicitly forfeited from previous match
  room.players = room.players.filter((p) => !p.forfeited);
  if (room.players.length < 2) {
    throw new Error("Need at least 2 players to start a rematch.");
  }
  if (!room.players.some((p) => p.id === room.hostId)) {
    room.hostId = room.players[0]!.id;
  }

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

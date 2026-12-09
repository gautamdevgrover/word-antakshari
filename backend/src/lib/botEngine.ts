import type { Server } from "socket.io";
import { getWordsStartingWith } from "./dictionary.js";
import { getRoomState, getUsedWords } from "./gameState.js";
import { submitBotWord } from "./gameEngine.js";
import type { BotDifficulty, RoomState } from "./types.js";

const FRIENDLY_START_LETTERS = "abcdefghlmnprst";
const HARD_TRICKY_ENDINGS = new Set(["q", "x", "z", "k", "j", "v"]);

const botTimersByRoom = new Map<string, Set<NodeJS.Timeout>>();

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function addRoomTimer(roomCode: string, timer: NodeJS.Timeout): void {
  const code = roomCode.toUpperCase();
  let set = botTimersByRoom.get(code);
  if (!set) {
    set = new Set<NodeJS.Timeout>();
    botTimersByRoom.set(code, set);
  }
  set.add(timer);
}

export function cancelBotTurn(roomCode: string): void {
  const code = roomCode.toUpperCase();
  const set = botTimersByRoom.get(code);
  if (!set) return;
  for (const timer of set) {
    clearTimeout(timer);
  }
  botTimersByRoom.delete(code);
}

function sampleFromPool(pool: string[], maxSamples = 80): string | null {
  if (pool.length === 0) return null;
  if (pool.length <= maxSamples) {
    return pool[Math.floor(Math.random() * pool.length)] || null;
  }
  return pool[Math.floor(Math.random() * pool.length)] || null;
}

export function pickBotWord(
  requiredLetter: string | null,
  usedWords: string[],
  difficulty: BotDifficulty = "medium"
): string | null {
  const letter = (
    requiredLetter ||
    FRIENDLY_START_LETTERS[Math.floor(Math.random() * FRIENDLY_START_LETTERS.length)] ||
    "s"
  ).toLowerCase();

  const usedSet = new Set(usedWords.map((w) => w.toLowerCase()));
  const candidates = getWordsStartingWith(letter).filter((w) => !usedSet.has(w));
  if (candidates.length === 0) return null;

  if (difficulty === "easy") {
    const shortPool = candidates.filter((w) => w.length >= 3 && w.length <= 5);
    const pool = shortPool.length > 0 ? shortPool : candidates.filter((w) => w.length <= 7);
    return sampleFromPool(pool.length > 0 ? pool : candidates);
  }

  if (difficulty === "insane") {
    // Insane: long high-scoring words (8-14 letters => +2 length bonus + high base score)
    // and strongly favor tricky endings (~70% chance when available)
    const longPool = candidates.filter((w) => w.length >= 8 && w.length <= 14);
    const strongPool = longPool.length > 0 ? longPool : candidates.filter((w) => w.length >= 6);
    const trickyLongPool = strongPool.filter((w) => HARD_TRICKY_ENDINGS.has(w[w.length - 1] || ""));
    if (trickyLongPool.length > 0 && Math.random() < 0.7) {
      return sampleFromPool(trickyLongPool);
    }
    if (strongPool.length > 0) {
      return sampleFromPool(strongPool);
    }
    return sampleFromPool(candidates);
  }

  if (difficulty === "hard") {
    const bonusPool = candidates.filter((w) => w.length >= 6 && w.length <= 9);
    const trickyPool = bonusPool.filter((w) => HARD_TRICKY_ENDINGS.has(w[w.length - 1] || ""));
    if (trickyPool.length > 0 && Math.random() < 0.35) {
      return sampleFromPool(trickyPool);
    }
    if (bonusPool.length > 0) {
      return sampleFromPool(bonusPool);
    }
    return sampleFromPool(candidates);
  }

  // Medium: balanced 4-7 letter words
  const medPool = candidates.filter((w) => w.length >= 4 && w.length <= 7);
  return sampleFromPool(medPool.length > 0 ? medPool : candidates);
}

function getTimingProfile(difficulty: BotDifficulty): {
  thinkingMs: number;
  charMs: number;
  preSubmitMs: number;
} {
  if (difficulty === "easy") {
    return {
      thinkingMs: randomInt(1900, 3400),
      charMs: randomInt(190, 290),
      preSubmitMs: randomInt(250, 450),
    };
  }
  if (difficulty === "insane") {
    return {
      thinkingMs: randomInt(220, 450),
      charMs: randomInt(40, 68),
      preSubmitMs: randomInt(60, 120),
    };
  }
  if (difficulty === "hard") {
    return {
      thinkingMs: randomInt(550, 1100),
      charMs: randomInt(75, 130),
      preSubmitMs: randomInt(120, 240),
    };
  }
  return {
    thinkingMs: randomInt(1000, 2000),
    charMs: randomInt(120, 190),
    preSubmitMs: randomInt(180, 320),
  };
}

export async function scheduleBotTurnIfNeeded(
  room: RoomState,
  io: Server,
  broadcastRoom: (room: RoomState) => void
): Promise<void> {
  const code = room.roomCode.toUpperCase();
  cancelBotTurn(code);

  if (room.status !== "active") return;

  const botPlayer = room.players.find(
    (p) => p.isBot && !p.forfeited && p.id === room.currentTurnPlayerId
  );
  const hasConnectedHuman = room.players.some((p) => !p.isBot && !p.forfeited && p.connected);
  if (!botPlayer || !hasConnectedHuman) return;

  const expectedTurnStartedAt = room.turnStartedAt;
  const usedWords = await getUsedWords(code);

  // Verify room/turn did not change while awaiting Redis
  const latestRoom = await getRoomState(code);
  if (
    !latestRoom ||
    latestRoom.status !== "active" ||
    latestRoom.currentTurnPlayerId !== botPlayer.id ||
    latestRoom.turnStartedAt !== expectedTurnStartedAt
  ) {
    return;
  }

  const difficulty = latestRoom.botDifficulty || "medium";
  const word = pickBotWord(latestRoom.requiredLetter, usedWords, difficulty);
  if (!word) {
    // No valid unused word exists for this letter — let turn timer expire naturally while showing dots
    const thinkTimer = setTimeout(() => {
      io.to(code).emit("player:typing", {
        playerId: botPlayer.id,
        isTyping: true,
        draft: "",
      });
    }, 900);
    addRoomTimer(code, thinkTimer);
    return;
  }

  const { thinkingMs, charMs, preSubmitMs } = getTimingProfile(difficulty);

  // 1. Start showing typing indicator (dots)
  const startTimer = setTimeout(() => {
    io.to(code).emit("player:typing", {
      playerId: botPlayer.id,
      isTyping: true,
      draft: "",
    });
  }, thinkingMs);
  addRoomTimer(code, startTimer);

  // 2. Stream bot's draft letter by letter so user sees live typing
  for (let i = 1; i <= word.length; i++) {
    const partial = word.slice(0, i);
    const keyTimer = setTimeout(() => {
      io.to(code).emit("player:typing", {
        playerId: botPlayer.id,
        isTyping: true,
        draft: partial,
      });
    }, thinkingMs + i * charMs);
    addRoomTimer(code, keyTimer);
  }

  // 3. Submit final word
  const submitAt = thinkingMs + word.length * charMs + preSubmitMs;
  const submitTimer = setTimeout(async () => {
    try {
      const result = await submitBotWord(code, botPlayer.id, word, broadcastRoom);
      if (!result) return;
      io.to(code).emit("player:typing", {
        playerId: botPlayer.id,
        isTyping: false,
        draft: "",
      });
      io.to(code).emit("word:accepted", {
        word: result.acceptedWord,
        score: result.score,
        speedBonus: result.speedBonus,
        nextLetter: result.nextLetter,
        submittingPlayer: result.submittingPlayer,
      });
      broadcastRoom(result.room);
    } catch (err) {
      console.error("Bot submission error:", err);
      io.to(code).emit("player:typing", {
        playerId: botPlayer.id,
        isTyping: false,
        draft: "",
      });
    }
  }, submitAt);
  addRoomTimer(code, submitTimer);
}

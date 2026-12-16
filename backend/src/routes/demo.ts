import { randomUUID } from "node:crypto";
import { Router } from "express";
import { pickBotWord } from "../lib/botEngine.js";
import { calculateWordScore, validateWord } from "../lib/dictionary.js";
import { redis } from "../lib/services.js";

export const demoRouter = Router();

const DEMO_DURATION_MS = 60_000;
const DEMO_TURN_MS = 15_000;

interface DemoWordEntry {
  word: string;
  by: "player" | "bot";
  score: number;
  timestamp: number;
}

interface DemoMatchState {
  demoId: string;
  startedAt: number;
  expiresAt: number;
  turnExpiresAt: number;
  currentTurn: "player" | "bot";
  requiredLetter: string | null;
  lastWord: string | null;
  usedWords: string[];
  words: DemoWordEntry[];
  playerScore: number;
  botScore: number;
}

function demoKey(demoId: string): string {
  return `demo_run:${demoId}`;
}

demoRouter.post("/start", async (_req, res) => {
  try {
    const now = Date.now();
    const state: DemoMatchState = {
      demoId: randomUUID(),
      startedAt: now,
      expiresAt: now + DEMO_DURATION_MS,
      turnExpiresAt: now + DEMO_TURN_MS,
      currentTurn: "player",
      requiredLetter: null,
      lastWord: null,
      usedWords: [],
      words: [],
      playerScore: 0,
      botScore: 0,
    };
    await redis.set(demoKey(state.demoId), JSON.stringify(state), { EX: 300 });
    res.json(state);
  } catch (err) {
    console.error("Failed to start demo match:", err);
    res.status(500).json({ error: "Could not start demo match." });
  }
});

demoRouter.post("/word", async (req, res) => {
  try {
    const demoId = typeof req.body?.demoId === "string" ? req.body.demoId.trim() : "";
    const rawWord = typeof req.body?.word === "string" ? req.body.word : "";
    if (!demoId) {
      res.status(400).json({ error: "Missing demo session." });
      return;
    }

    const raw = await redis.get(demoKey(demoId));
    if (!raw) {
      res.status(404).json({ error: "Demo match expired." });
      return;
    }

    const state = JSON.parse(raw) as DemoMatchState;
    const now = Date.now();
    if (now > state.expiresAt + 1200) {
      res.status(400).json({ error: "Demo match has ended." });
      return;
    }
    if (state.currentTurn !== "player") {
      res.status(400).json({ error: "Wait for WordBot's turn." });
      return;
    }

    const check = validateWord(rawWord, state.requiredLetter, state.usedWords);
    if (!check.valid || !check.word || !check.nextLetter) {
      res.status(400).json({ error: check.error || "Invalid word." });
      return;
    }

    const score = check.score ?? calculateWordScore(check.word);
    state.words.push({ word: check.word, by: "player", score, timestamp: now });
    state.usedWords.push(check.word);
    state.playerScore += score;
    state.lastWord = check.word;
    state.requiredLetter = check.nextLetter;
    state.currentTurn = "bot";
    state.turnExpiresAt = Math.min(state.expiresAt, now + DEMO_TURN_MS);

    await redis.set(demoKey(demoId), JSON.stringify(state), { EX: 300 });
    res.json(state);
  } catch (err) {
    console.error("Failed to submit demo word:", err);
    res.status(500).json({ error: "Could not validate word." });
  }
});

demoRouter.post("/bot-turn", async (req, res) => {
  try {
    const demoId = typeof req.body?.demoId === "string" ? req.body.demoId.trim() : "";
    if (!demoId) {
      res.status(400).json({ error: "Missing demo session." });
      return;
    }

    const raw = await redis.get(demoKey(demoId));
    if (!raw) {
      res.status(404).json({ error: "Demo match expired." });
      return;
    }

    const state = JSON.parse(raw) as DemoMatchState;
    const now = Date.now();
    if (now > state.expiresAt + 1000) {
      res.json(state);
      return;
    }
    if (state.currentTurn !== "bot") {
      res.json(state);
      return;
    }

    const botWord = pickBotWord(state.requiredLetter, state.usedWords, "medium");
    if (botWord) {
      const score = calculateWordScore(botWord);
      state.words.push({ word: botWord, by: "bot", score, timestamp: now });
      state.usedWords.push(botWord);
      state.botScore += score;
      state.lastWord = botWord;
      state.requiredLetter = botWord[botWord.length - 1]!;
    } else {
      state.playerScore += 5;
      state.requiredLetter = null;
      state.lastWord = null;
    }

    state.currentTurn = "player";
    state.turnExpiresAt = Math.min(state.expiresAt, now + DEMO_TURN_MS);

    await redis.set(demoKey(demoId), JSON.stringify(state), { EX: 300 });
    res.json(state);
  } catch (err) {
    console.error("Failed to run demo bot turn:", err);
    res.status(500).json({ error: "Bot turn error." });
  }
});

demoRouter.post("/timeout", async (req, res) => {
  try {
    const demoId = typeof req.body?.demoId === "string" ? req.body.demoId.trim() : "";
    if (!demoId) {
      res.status(400).json({ error: "Missing demo session." });
      return;
    }

    const raw = await redis.get(demoKey(demoId));
    if (!raw) {
      res.status(404).json({ error: "Demo match expired." });
      return;
    }

    const state = JSON.parse(raw) as DemoMatchState;
    const now = Date.now();
    if (now < state.turnExpiresAt - 450) {
      res.json(state);
      return;
    }
    if (now > state.expiresAt + 1000) {
      res.json(state);
      return;
    }

    if (state.currentTurn === "player") {
      state.botScore += 5;
    } else {
      state.playerScore += 5;
    }

    state.currentTurn = "player";
    state.requiredLetter = null;
    state.lastWord = null;
    state.turnExpiresAt = Math.min(state.expiresAt, now + DEMO_TURN_MS);

    await redis.set(demoKey(demoId), JSON.stringify(state), { EX: 300 });
    res.json(state);
  } catch (err) {
    console.error("Failed to process demo timeout:", err);
    res.status(500).json({ error: "Timeout sync failed." });
  }
});

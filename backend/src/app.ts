import express from "express";
import { prisma, redis } from "./lib/services.js";

export const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));

app.get("/health/live", (_req, res) => {
  res.json({ status: "ok", service: "backend" });
});

app.get("/health", async (_req, res) => {
  const results = await Promise.allSettled([
    prisma.$queryRaw`SELECT 1`,
    redis.ping(),
  ]);
  const database = results[0].status === "fulfilled";
  const cache = results[1].status === "fulfilled";
  res.set("Cache-Control", "no-store").status(database && cache ? 200 : 503).json({
    status: database && cache ? "ok" : "unavailable",
    service: "backend",
    dependencies: {
      postgres: database ? "ok" : "unavailable",
      redis: cache ? "ok" : "unavailable",
    },
  });
});

interface WordMeaningPayload {
  found: boolean;
  word: string;
  phonetic?: string;
  partOfSpeech?: string;
  definition?: string;
  example?: string;
}

app.get("/word/:word", async (req, res) => {
  const raw = (req.params.word || "").trim().toLowerCase();
  if (!/^[a-z]{2,35}$/.test(raw)) {
    res.status(400).json({ error: "Invalid word" });
    return;
  }

  const cacheKey = `meaning:${raw}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      res.set("Cache-Control", "public, max-age=86400").json(JSON.parse(cached));
      return;
    }
  } catch {
    // Cache read failed; fall through to API lookup
  }

  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(raw)}`,
      { signal: AbortSignal.timeout(4000) }
    );

    if (!response.ok) {
      const notFound: WordMeaningPayload = { found: false, word: raw };
      await redis.set(cacheKey, JSON.stringify(notFound), { EX: 3600 }).catch(() => {});
      res.json(notFound);
      return;
    }

    const entries = (await response.json()) as Array<{
      word?: string;
      phonetic?: string;
      phonetics?: Array<{ text?: string }>;
      meanings?: Array<{
        partOfSpeech?: string;
        definitions?: Array<{ definition?: string; example?: string }>;
      }>;
    }>;

    const firstEntry = entries?.[0];
    const firstMeaning = firstEntry?.meanings?.[0];
    const firstDef = firstMeaning?.definitions?.[0];
    const phonetic =
      firstEntry?.phonetic || firstEntry?.phonetics?.find((p) => p.text)?.text;

    if (!firstDef?.definition) {
      const notFound: WordMeaningPayload = { found: false, word: raw };
      await redis.set(cacheKey, JSON.stringify(notFound), { EX: 3600 }).catch(() => {});
      res.json(notFound);
      return;
    }

    const payload: WordMeaningPayload = {
      found: true,
      word: raw,
      ...(phonetic ? { phonetic } : {}),
      ...(firstMeaning?.partOfSpeech ? { partOfSpeech: firstMeaning.partOfSpeech } : {}),
      definition: firstDef.definition,
      ...(firstDef.example ? { example: firstDef.example } : {}),
    };

    await redis.set(cacheKey, JSON.stringify(payload), { EX: 604800 }).catch(() => {});
    res.set("Cache-Control", "public, max-age=86400").json(payload);
  } catch {
    res.json({ found: false, word: raw });
  }
});

import dns from "node:dns";
import express from "express";
import { getLiveMatchSummaries } from "./lib/gameState.js";
import { getOnlineUserCount } from "./lib/presence.js";
import { prisma, redis } from "./lib/services.js";
import { authRouter } from "./routes/auth.js";
import { adminRouter } from "./routes/admin.js";
import { dailyRouter } from "./routes/daily.js";
import { demoRouter } from "./routes/demo.js";
import { feedbackRouter } from "./routes/feedback.js";
import { friendsRouter } from "./routes/friends.js";
import { roomsRouter } from "./routes/rooms.js";
import { usersRouter } from "./routes/users.js";

// Prefer IPv4 first inside Docker containers without IPv6 routing
dns.setDefaultResultOrder("ipv4first");

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use("/users/me/profile", express.json({ limit: "256kb" }));
app.use(express.json({ limit: "16kb" }));

app.use("/auth", authRouter);
app.use("/admin", adminRouter);
app.use("/users", usersRouter);
app.use("/friends", friendsRouter);
app.use("/rooms", roomsRouter);
app.use("/daily", dailyRouter);
app.use("/demo", demoRouter);
app.use("/feedback", feedbackRouter);

let cachedPublicStats: {
  expiresAt: number;
  totalMatchesPlayed: number;
  totalPlayers: number;
} | null = null;

app.get("/stats/public", async (_req, res) => {
  try {
    const now = Date.now();
    if (!cachedPublicStats || cachedPublicStats.expiresAt <= now) {
      const [totalMatchesPlayed, totalPlayers] = await Promise.all([
        prisma.match.count(),
        prisma.user.count(),
      ]);
      cachedPublicStats = {
        expiresAt: now + 15_000,
        totalMatchesPlayed,
        totalPlayers,
      };
    }
    const liveMatches = await getLiveMatchSummaries().catch(() => []);
    res.set("Cache-Control", "no-store").json({
      onlinePlayers: getOnlineUserCount(),
      liveMatches: liveMatches.length,
      totalMatchesPlayed: cachedPublicStats.totalMatchesPlayed,
      totalPlayers: cachedPublicStats.totalPlayers,
    });
  } catch (err) {
    console.error("Failed to fetch public stats:", err);
    res.json({
      onlinePlayers: getOnlineUserCount(),
      liveMatches: 0,
      totalMatchesPlayed: 0,
      totalPlayers: 0,
    });
  }
});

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

const DATAMUSE_POS_MAP: Record<string, string> = {
  n: "noun",
  v: "verb",
  adj: "adjective",
  adv: "adverb",
};

function stripHtmlTags(rawHtml: string): string {
  return rawHtml
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchDictionaryApi(
  word: string
): Promise<{ payload: WordMeaningPayload | null; errored: boolean }> {
  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (response.status === 404) {
      return { payload: null, errored: false };
    }
    if (!response.ok) {
      console.warn(`dictionaryapi.dev returned HTTP ${response.status} for "${word}"`);
      return { payload: null, errored: true };
    }

    const entries = (await response.json()) as Array<{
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
      return { payload: null, errored: false };
    }

    return {
      errored: false,
      payload: {
        found: true,
        word,
        ...(phonetic ? { phonetic } : {}),
        ...(firstMeaning?.partOfSpeech ? { partOfSpeech: firstMeaning.partOfSpeech } : {}),
        definition: firstDef.definition,
        ...(firstDef.example ? { example: firstDef.example } : {}),
      },
    };
  } catch (err) {
    console.warn(`dictionaryapi.dev failed for "${word}":`, err);
    return { payload: null, errored: true };
  }
}

async function fetchDatamuse(
  word: string
): Promise<{ payload: WordMeaningPayload | null; errored: boolean }> {
  try {
    const response = await fetch(
      `https://api.datamuse.com/words?sp=${encodeURIComponent(word)}&qe=sp&md=dp&max=3`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!response.ok) {
      console.warn(`datamuse returned HTTP ${response.status} for "${word}"`);
      return { payload: null, errored: true };
    }

    const entries = (await response.json()) as Array<{
      word?: string;
      defs?: string[];
    }>;

    const match = entries?.find((e) => e.word?.toLowerCase() === word && e.defs?.length);
    if (!match?.defs?.length) {
      return { payload: null, errored: false };
    }

    for (const rawDef of match.defs) {
      const tabIdx = rawDef.indexOf("\t");
      const rawPos = tabIdx >= 0 ? rawDef.slice(0, tabIdx).trim().toLowerCase() : "";
      const defText = (tabIdx >= 0 ? rawDef.slice(tabIdx + 1) : rawDef).trim();
      if (!defText) continue;

      const partOfSpeech = DATAMUSE_POS_MAP[rawPos];
      return {
        errored: false,
        payload: {
          found: true,
          word,
          ...(partOfSpeech ? { partOfSpeech } : {}),
          definition: defText,
        },
      };
    }

    return { payload: null, errored: false };
  } catch (err) {
    console.warn(`datamuse failed for "${word}":`, err);
    return { payload: null, errored: true };
  }
}

async function fetchWiktionary(
  word: string
): Promise<{ payload: WordMeaningPayload | null; errored: boolean }> {
  try {
    const response = await fetch(
      `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
      {
        headers: { "User-Agent": "WordAntakshari/1.0 (https://antakshari.gautamdevgrover.online)" },
        signal: AbortSignal.timeout(3500),
      }
    );
    if (response.status === 404) {
      return { payload: null, errored: false };
    }
    if (!response.ok) {
      console.warn(`wiktionary returned HTTP ${response.status} for "${word}"`);
      return { payload: null, errored: true };
    }

    const data = (await response.json()) as {
      en?: Array<{
        partOfSpeech?: string;
        definitions?: Array<{ definition?: string; examples?: string[] }>;
      }>;
    };

    const enSection = data?.en?.find((sec) => sec.definitions?.some((d) => d.definition));
    const firstDef = enSection?.definitions?.find((d) => stripHtmlTags(d.definition || ""));
    if (!firstDef?.definition) {
      return { payload: null, errored: false };
    }

    const cleanDef = stripHtmlTags(firstDef.definition);
    const cleanExample = firstDef.examples?.[0] ? stripHtmlTags(firstDef.examples[0]) : undefined;
    const pos = enSection?.partOfSpeech?.toLowerCase();

    return {
      errored: false,
      payload: {
        found: true,
        word,
        ...(pos ? { partOfSpeech: pos } : {}),
        definition: cleanDef,
        ...(cleanExample ? { example: cleanExample } : {}),
      },
    };
  } catch (err) {
    console.warn(`wiktionary failed for "${word}":`, err);
    return { payload: null, errored: true };
  }
}

app.get("/word/:word", async (req, res) => {
  const raw = (req.params.word || "").trim().toLowerCase();
  if (!/^[a-z]{2,35}$/.test(raw)) {
    res.status(400).json({ error: "Invalid word" });
    return;
  }

  const cacheKey = `meaning:v2:${raw}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as WordMeaningPayload;
      if (parsed.found) {
        res.set("Cache-Control", "public, max-age=86400");
      }
      res.json(parsed);
      return;
    }
  } catch {
    // Cache read failed; fall through to API lookup
  }

  // Run DictionaryAPI (phonetics/examples) + Datamuse (broad coverage incl. proper nouns) in parallel
  const [dictResult, datamuseResult] = await Promise.all([
    fetchDictionaryApi(raw),
    fetchDatamuse(raw),
  ]);

  let payload = dictResult.payload ?? datamuseResult.payload;
  let hadError = dictResult.errored || datamuseResult.errored;

  if (!payload) {
    const wikiResult = await fetchWiktionary(raw);
    payload = wikiResult.payload;
    hadError = hadError || wikiResult.errored;
  }

  if (payload?.found) {
    await redis.set(cacheKey, JSON.stringify(payload), { EX: 604800 }).catch(() => {});
    res.set("Cache-Control", "public, max-age=86400").json(payload);
    return;
  }

  const notFound: WordMeaningPayload = { found: false, word: raw };
  // Never poison Redis cache when an upstream provider errored/timed out
  if (!hadError) {
    await redis.set(cacheKey, JSON.stringify(notFound), { EX: 300 }).catch(() => {});
  }
  res.set("Cache-Control", "no-store").json(notFound);
});

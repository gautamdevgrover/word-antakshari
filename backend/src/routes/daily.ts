import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  type AuthenticatedRequest,
  buildAvatarUrl,
  requireAuth,
  resolveUserFromCookieHeader,
} from "../lib/auth.js";
import { calculateWordScore, englishWordSet, validateWord } from "../lib/dictionary.js";
import { prisma, redis } from "../lib/services.js";

export const dailyRouter = Router();

const DAILY_DURATION_MS = 60_000;
const DAILY_SPEED_BONUS_MS = 5_000;
const DAILY_SPEED_BONUS_PTS = 4;

const SEED_CANDIDATES = [
  "apple", "tiger", "magic", "cloud", "flame", "brain", "spark", "river",
  "stone", "crown", "plant", "light", "dream", "storm", "ocean", "music",
  "pearl", "laser", "orbit", "comet", "maple", "chess", "amber", "steel",
  "prism", "quest", "delta", "pulse", "swift", "lunar", "coral", "ember",
].filter((w) => englishWordSet.has(w));

interface DailyWordEntry {
  word: string;
  score: number;
  speedBonus: number;
  timestamp: number;
}

interface DailyRunState {
  runId: string;
  userId: string;
  dateKey: string;
  seedWord: string;
  requiredLetter: string;
  usedWords: string[];
  words: DailyWordEntry[];
  score: number;
  isOfficial: boolean;
  startedAt: number;
  expiresAt: number;
  turnStartedAt: number;
}

function getDailyDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getPreviousDateKey(dateKey: string): string {
  const dt = new Date(`${dateKey}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(now = new Date()): string {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

function getDailySeedWord(dateKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const pool = SEED_CANDIDATES.length > 0 ? SEED_CANDIDATES : ["apple", "tiger", "spark"];
  return pool[hash % pool.length]!;
}

function runKey(runId: string): string {
  return `daily_run:${runId}`;
}

async function getDailyLeaderboardAndCount(dateKey: string) {
  const [rows, totalParticipants] = await Promise.all([
    prisma.dailyChallengeEntry.findMany({
      where: { dateKey },
      orderBy: [{ score: "desc" }, { wordsCount: "desc" }, { createdAt: "asc" }],
      take: 15,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarColor: true,
            avatarEmoji: true,
            avatarImage: true,
          },
        },
      },
    }),
    prisma.dailyChallengeEntry.count({ where: { dateKey } }),
  ]);

  const leaderboard = rows.map((row, index) => ({
    rank: index + 1,
    userId: row.user.id,
    username: row.user.username,
    displayName: row.user.displayName,
    avatarColor: row.user.avatarColor,
    avatarEmoji: row.user.avatarEmoji,
    avatarImage: buildAvatarUrl(row.user.username, row.user.avatarImage),
    score: row.score,
    wordsCount: row.wordsCount,
    longestWord: row.longestWord,
    createdAt: row.createdAt.toISOString(),
  }));

  return { leaderboard, totalParticipants };
}

dailyRouter.get("/", async (req, res) => {
  try {
    const authUser = await resolveUserFromCookieHeader(req.headers.cookie).catch(() => null);
    const dateKey = getDailyDateKey();
    const seedWord = getDailySeedWord(dateKey);
    const nextResetAt = getNextUtcMidnightIso();

    const [{ leaderboard, totalParticipants }, myEntry] = await Promise.all([
      getDailyLeaderboardAndCount(dateKey),
      authUser
        ? prisma.dailyChallengeEntry.findUnique({
            where: { userId_dateKey: { userId: authUser.id, dateKey } },
          })
        : Promise.resolve(null),
    ]);

    let myRank: number | null = null;
    if (myEntry) {
      const ahead = await prisma.dailyChallengeEntry.count({
        where: {
          dateKey,
          OR: [
            { score: { gt: myEntry.score } },
            {
              score: myEntry.score,
              wordsCount: { gt: myEntry.wordsCount },
            },
            {
              score: myEntry.score,
              wordsCount: myEntry.wordsCount,
              createdAt: { lt: myEntry.createdAt },
            },
          ],
        },
      });
      myRank = ahead + 1;
    }

    res.set("Cache-Control", "no-store").json({
      dateKey,
      seedWord,
      durationSeconds: DAILY_DURATION_MS / 1000,
      nextResetAt,
      totalParticipants,
      leaderboard,
      dailyStreak: authUser?.dailyStreak ?? 0,
      myEntry: myEntry
        ? {
            score: myEntry.score,
            wordsCount: myEntry.wordsCount,
            longestWord: myEntry.longestWord,
            rank: myRank,
            words: Array.isArray(myEntry.wordsJson) ? myEntry.wordsJson : [],
            createdAt: myEntry.createdAt.toISOString(),
          }
        : null,
    });
  } catch (err) {
    console.error("Failed to fetch daily challenge:", err);
    res.status(500).json({ error: "Could not load Daily Challenge." });
  }
});

dailyRouter.post("/start", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const dateKey = getDailyDateKey();
    const seedWord = getDailySeedWord(dateKey);
    const existing = await prisma.dailyChallengeEntry.findUnique({
      where: { userId_dateKey: { userId, dateKey } },
      select: { id: true },
    });

    const now = Date.now();
    const run: DailyRunState = {
      runId: randomUUID(),
      userId,
      dateKey,
      seedWord,
      requiredLetter: seedWord[seedWord.length - 1]!,
      usedWords: [seedWord],
      words: [],
      score: 0,
      isOfficial: !existing,
      startedAt: now,
      expiresAt: now + DAILY_DURATION_MS,
      turnStartedAt: now,
    };

    await redis.set(runKey(run.runId), JSON.stringify(run), { EX: 180 });

    res.json({
      runId: run.runId,
      dateKey: run.dateKey,
      seedWord: run.seedWord,
      requiredLetter: run.requiredLetter,
      durationSeconds: DAILY_DURATION_MS / 1000,
      startedAt: run.startedAt,
      expiresAt: run.expiresAt,
      isOfficial: run.isOfficial,
    });
  } catch (err) {
    console.error("Failed to start daily sprint:", err);
    res.status(500).json({ error: "Could not start Daily Sprint." });
  }
});

dailyRouter.post("/word", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const runId = typeof req.body?.runId === "string" ? req.body.runId.trim() : "";
    const wordRaw = typeof req.body?.word === "string" ? req.body.word : "";
    if (!runId) {
      res.status(400).json({ error: "Missing daily sprint session." });
      return;
    }

    const raw = await redis.get(runKey(runId));
    if (!raw) {
      res.status(404).json({ error: "Daily sprint session expired." });
      return;
    }

    const run = JSON.parse(raw) as DailyRunState;
    if (run.userId !== userId) {
      res.status(403).json({ error: "Unauthorized daily sprint session." });
      return;
    }

    const now = Date.now();
    if (now > run.expiresAt + 1500) {
      res.status(400).json({ error: "Time's up for this sprint!" });
      return;
    }

    const check = validateWord(wordRaw, run.requiredLetter, run.usedWords);
    if (!check.valid || !check.word || !check.nextLetter) {
      res.status(400).json({ error: check.error || "Invalid word." });
      return;
    }

    const baseScore = check.score ?? calculateWordScore(check.word);
    const speedBonus = now - run.turnStartedAt <= DAILY_SPEED_BONUS_MS ? DAILY_SPEED_BONUS_PTS : 0;
    const totalWordScore = baseScore + speedBonus;

    const entry: DailyWordEntry = {
      word: check.word,
      score: totalWordScore,
      speedBonus,
      timestamp: now,
    };

    run.words.push(entry);
    run.usedWords.push(check.word);
    run.score += totalWordScore;
    run.requiredLetter = check.nextLetter;
    run.turnStartedAt = now;

    await redis.set(runKey(runId), JSON.stringify(run), { EX: 180 });

    res.json({
      valid: true,
      entry,
      totalScore: run.score,
      requiredLetter: run.requiredLetter,
      remainingMs: Math.max(0, run.expiresAt - now),
    });
  } catch (err) {
    console.error("Failed to submit daily sprint word:", err);
    res.status(500).json({ error: "Could not submit word." });
  }
});

dailyRouter.post("/finish", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const runId = typeof req.body?.runId === "string" ? req.body.runId.trim() : "";
    if (!runId) {
      res.status(400).json({ error: "Missing daily sprint session." });
      return;
    }

    const raw = await redis.get(runKey(runId));
    if (!raw) {
      res.status(404).json({ error: "Daily sprint session expired." });
      return;
    }

    const run = JSON.parse(raw) as DailyRunState;
    if (run.userId !== userId) {
      res.status(403).json({ error: "Unauthorized daily sprint session." });
      return;
    }

    await redis.del(runKey(runId));

    const longestWord = run.words.reduce<string | null>(
      (best, cur) => (!best || cur.word.length > best.length ? cur.word : best),
      null
    );

    let savedOfficial = false;
    let updatedStreak = req.authUser!.dailyStreak ?? 0;

    if (run.isOfficial) {
      const existing = await prisma.dailyChallengeEntry.findUnique({
        where: { userId_dateKey: { userId, dateKey: run.dateKey } },
      });

      if (!existing) {
        const prevDateKey = getPreviousDateKey(run.dateKey);
        const nextStreak =
          req.authUser!.lastDailyDate === prevDateKey
            ? (req.authUser!.dailyStreak ?? 0) + 1
            : req.authUser!.lastDailyDate === run.dateKey
            ? (req.authUser!.dailyStreak ?? 1)
            : 1;

        const nextLongest =
          longestWord &&
          (!req.authUser!.longestWord || longestWord.length > req.authUser!.longestWord.length)
            ? longestWord
            : req.authUser!.longestWord;

        await prisma.$transaction([
          prisma.dailyChallengeEntry.create({
            data: {
              userId,
              dateKey: run.dateKey,
              seedWord: run.seedWord,
              score: run.score,
              wordsCount: run.words.length,
              longestWord,
              wordsJson: run.words as unknown as object[],
            },
          }),
          prisma.user.update({
            where: { id: userId },
            data: {
              dailyStreak: nextStreak,
              lastDailyDate: run.dateKey,
              longestWord: nextLongest,
            },
          }),
        ]);

        savedOfficial = true;
        updatedStreak = nextStreak;
      }
    }

    const { leaderboard, totalParticipants } = await getDailyLeaderboardAndCount(run.dateKey);
    const officialRow = await prisma.dailyChallengeEntry.findUnique({
      where: { userId_dateKey: { userId, dateKey: run.dateKey } },
    });

    let rank: number | null = null;
    if (officialRow) {
      const ahead = await prisma.dailyChallengeEntry.count({
        where: {
          dateKey: run.dateKey,
          OR: [
            { score: { gt: officialRow.score } },
            { score: officialRow.score, wordsCount: { gt: officialRow.wordsCount } },
            {
              score: officialRow.score,
              wordsCount: officialRow.wordsCount,
              createdAt: { lt: officialRow.createdAt },
            },
          ],
        },
      });
      rank = ahead + 1;
    }

    res.json({
      dateKey: run.dateKey,
      seedWord: run.seedWord,
      score: run.score,
      wordsCount: run.words.length,
      longestWord,
      words: run.words,
      isOfficial: savedOfficial,
      rank,
      totalParticipants,
      dailyStreak: updatedStreak,
      leaderboard,
    });
  } catch (err) {
    console.error("Failed to finish daily sprint:", err);
    res.status(500).json({ error: "Could not save daily sprint result." });
  }
});

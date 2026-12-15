import { Router } from "express";
import { type AuthenticatedRequest, buildAvatarUrl, requireAdmin } from "../lib/auth.js";
import {
  MIN_WORD_LENGTH,
  addCustomWordsToDictionary,
  englishWordSet,
  removeCustomWordFromDictionary,
} from "../lib/dictionary.js";
import { getLiveMatchSummaries } from "../lib/gameState.js";
import { getOnlineUserCount } from "../lib/presence.js";
import { prisma } from "../lib/services.js";

export const adminRouter = Router();

adminRouter.use(requireAdmin);

const ALLOWED_STATUSES = new Set(["pending", "reviewed", "approved", "dismissed"]);

function utcDateKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

adminRouter.get("/overview", async (_req, res) => {
  try {
    const now = new Date();
    const todayKey = utcDateKey(now);
    const dayAgo = new Date(now.getTime() - 86_400_000);
    const sevenDaysAgo = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6, 0, 0, 0, 0)
    );

    const [
      totalUsers,
      usersLast24h,
      usersLast7d,
      googleUsersCount,
      totalMatches,
      matchesLast24h,
      pendingFeedback,
      pendingMissingWords,
      customWordsCount,
      dailyParticipantsToday,
      dailySubmissionsTotal,
      recentUsers7d,
      recentMatches7d,
      topDailyToday,
      activeRooms,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
      prisma.user.count({ where: { googleId: { not: null } } }),
      prisma.match.count(),
      prisma.match.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.feedback.count({ where: { status: "pending" } }),
      prisma.feedback.count({ where: { status: "pending", category: "missing_word" } }),
      prisma.customWord.count(),
      prisma.dailyChallengeEntry.count({ where: { dateKey: todayKey } }),
      prisma.dailyChallengeEntry.count(),
      prisma.user.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true },
      }),
      prisma.match.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true },
      }),
      prisma.dailyChallengeEntry.findMany({
        where: { dateKey: todayKey },
        orderBy: [{ score: "desc" }, { wordsCount: "desc" }, { createdAt: "asc" }],
        take: 5,
        include: {
          user: {
            select: {
              username: true,
              displayName: true,
              avatarColor: true,
              avatarEmoji: true,
              avatarImage: true,
            },
          },
        },
      }),
      getLiveMatchSummaries().catch(() => []),
    ]);

    const buckets = new Map<string, { dateKey: string; label: string; signups: number; matches: number }>();
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i, 0, 0, 0, 0)
      );
      const key = utcDateKey(dt);
      const label = dt.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
      buckets.set(key, { dateKey: key, label, signups: 0, matches: 0 });
    }

    for (const u of recentUsers7d) {
      const b = buckets.get(utcDateKey(u.createdAt));
      if (b) b.signups += 1;
    }
    for (const m of recentMatches7d) {
      const b = buckets.get(utcDateKey(m.createdAt));
      if (b) b.matches += 1;
    }

    res.set("Cache-Control", "no-store").json({
      live: {
        onlinePlayers: getOnlineUserCount(),
        liveMatchesCount: activeRooms.length,
        activeRooms,
      },
      counts: {
        totalUsers,
        usersLast24h,
        usersLast7d,
        googleUsersCount,
        totalMatches,
        matchesLast24h,
        pendingFeedback,
        pendingMissingWords,
        customWordsCount,
        totalDictionaryWords: englishWordSet.size,
        dailyParticipantsToday,
        dailySubmissionsTotal,
      },
      dailyChart: Array.from(buckets.values()),
      topDailyToday: topDailyToday.map((row, idx) => ({
        rank: idx + 1,
        username: row.user.username,
        displayName: row.user.displayName,
        avatarColor: row.user.avatarColor,
        avatarEmoji: row.user.avatarEmoji,
        avatarImage: buildAvatarUrl(row.user.username, row.user.avatarImage),
        score: row.score,
        wordsCount: row.wordsCount,
        longestWord: row.longestWord,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch admin overview:", err);
    res.status(500).json({ error: "Could not load admin overview." });
  }
});

adminRouter.get("/feedback", async (req, res) => {
  try {
    const category = typeof req.query.category === "string" ? req.query.category.trim() : "all";
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "all";
    const rawLimit = Number(req.query.limit ?? 100);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 100;

    const where: { category?: string; status?: string } = {};
    if (category && category !== "all") where.category = category;
    if (status && status !== "all") where.status = status;

    const rows = await prisma.feedback.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      take: limit,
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
    });

    res.set("Cache-Control", "no-store").json({
      items: rows.map((r) => ({
        id: r.id,
        category: r.category,
        message: r.message,
        flaggedWord: r.flaggedWord,
        inDictionary: r.flaggedWord ? englishWordSet.has(r.flaggedWord.toLowerCase()) : false,
        rating: r.rating,
        context: r.context,
        status: r.status,
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        user: r.user
          ? {
              id: r.user.id,
              username: r.user.username,
              displayName: r.user.displayName,
              avatarColor: r.user.avatarColor,
              avatarEmoji: r.user.avatarEmoji,
              avatarImage: buildAvatarUrl(r.user.username, r.user.avatarImage),
            }
          : null,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch admin feedback:", err);
    res.status(500).json({ error: "Could not load feedback list." });
  }
});

adminRouter.patch("/feedback/:id", async (req, res) => {
  try {
    const id = String(req.params.id || "").trim();
    const status = typeof req.body?.status === "string" ? req.body.status.trim().toLowerCase() : "";
    if (!id || !ALLOWED_STATUSES.has(status)) {
      res.status(400).json({ error: "Invalid feedback status." });
      return;
    }

    const updated = await prisma.feedback.update({
      where: { id },
      data: {
        status,
        reviewedAt: status === "pending" ? null : new Date(),
      },
      select: { id: true, status: true, reviewedAt: true },
    });

    res.json({
      id: updated.id,
      status: updated.status,
      reviewedAt: updated.reviewedAt?.toISOString() ?? null,
    });
  } catch (err) {
    console.error("Failed to update feedback:", err);
    res.status(500).json({ error: "Could not update feedback status." });
  }
});

adminRouter.post("/feedback/:id/approve-word", async (req: AuthenticatedRequest, res) => {
  try {
    const id = String(req.params.id || "").trim();
    const existing = await prisma.feedback.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: "Feedback item not found." });
      return;
    }

    const rawWord =
      typeof req.body?.word === "string" && req.body.word.trim()
        ? req.body.word
        : existing.flaggedWord || "";
    const word = rawWord.trim().toLowerCase().replace(/[^a-z]/g, "");

    if (word.length < MIN_WORD_LENGTH || word.length > 32) {
      res.status(400).json({ error: "Word must be 3–32 English letters." });
      return;
    }

    await prisma.customWord.upsert({
      where: { word },
      update: {},
      create: {
        word,
        addedBy: req.authUser?.username || "admin",
      },
    });
    addCustomWordsToDictionary([word]);

    const now = new Date();
    await prisma.feedback.updateMany({
      where: {
        OR: [
          { id },
          { category: "missing_word", flaggedWord: word, status: "pending" },
        ],
      },
      data: { status: "approved", reviewedAt: now },
    });

    res.json({
      ok: true,
      word,
      totalDictionaryWords: englishWordSet.size,
    });
  } catch (err) {
    console.error("Failed to approve word from feedback:", err);
    res.status(500).json({ error: "Could not approve word." });
  }
});

adminRouter.delete("/feedback/:id", async (req, res) => {
  try {
    const id = String(req.params.id || "").trim();
    await prisma.feedback.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    console.error("Failed to delete feedback:", err);
    res.status(500).json({ error: "Could not delete feedback." });
  }
});

adminRouter.get("/dictionary", async (_req, res) => {
  try {
    const customWords = await prisma.customWord.findMany({
      orderBy: { createdAt: "desc" },
    });
    res.set("Cache-Control", "no-store").json({
      totalDictionaryWords: englishWordSet.size,
      customWords: customWords.map((w) => ({
        word: w.word,
        addedBy: w.addedBy,
        createdAt: w.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("Failed to load custom dictionary:", err);
    res.status(500).json({ error: "Could not load custom dictionary." });
  }
});

adminRouter.post("/dictionary", async (req: AuthenticatedRequest, res) => {
  try {
    const raw = typeof req.body?.word === "string" ? req.body.word : "";
    const word = raw.trim().toLowerCase();
    if (!/^[a-z]{3,32}$/.test(word)) {
      res.status(400).json({ error: "Word must contain 3–32 English letters (a–z only)." });
      return;
    }

    const alreadyInCore = englishWordSet.has(word);
    if (!alreadyInCore) {
      await prisma.customWord.upsert({
        where: { word },
        update: {},
        create: {
          word,
          addedBy: req.authUser?.username || "admin",
        },
      });
      addCustomWordsToDictionary([word]);
    }

    await prisma.feedback.updateMany({
      where: { category: "missing_word", flaggedWord: word, status: "pending" },
      data: { status: "approved", reviewedAt: new Date() },
    });

    res.status(alreadyInCore ? 200 : 201).json({
      ok: true,
      word,
      alreadyExisted: alreadyInCore,
      totalDictionaryWords: englishWordSet.size,
    });
  } catch (err) {
    console.error("Failed to add custom dictionary word:", err);
    res.status(500).json({ error: "Could not add word to dictionary." });
  }
});

adminRouter.delete("/dictionary/:word", async (req, res) => {
  try {
    const word = String(req.params.word || "").trim().toLowerCase();
    if (!word) {
      res.status(400).json({ error: "Invalid word." });
      return;
    }

    await prisma.customWord.delete({ where: { word } }).catch(() => {});
    removeCustomWordFromDictionary(word);

    res.json({
      ok: true,
      totalDictionaryWords: englishWordSet.size,
    });
  } catch (err) {
    console.error("Failed to remove custom word:", err);
    res.status(500).json({ error: "Could not remove custom word." });
  }
});

adminRouter.get("/users", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const rawLimit = Number(req.query.limit ?? 60);
    const limit = Number.isFinite(rawLimit) ? Math.min(150, Math.max(1, Math.floor(rawLimit))) : 60;

    const users = await prisma.user.findMany({
      where: q
        ? {
            OR: [
              { username: { contains: q.toLowerCase(), mode: "insensitive" } },
              { displayName: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: [{ lastSeenAt: "desc" }],
      take: limit,
      select: {
        id: true,
        username: true,
        displayName: true,
        email: true,
        googleId: true,
        avatarColor: true,
        avatarEmoji: true,
        avatarImage: true,
        wins: true,
        losses: true,
        draws: true,
        matchesPlayed: true,
        totalScore: true,
        bestMatchScore: true,
        longestWord: true,
        currentStreak: true,
        bestStreak: true,
        dailyStreak: true,
        lastSeenAt: true,
        createdAt: true,
      },
    });

    res.set("Cache-Control", "no-store").json({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        email: u.email,
        hasGoogle: Boolean(u.googleId),
        avatarColor: u.avatarColor,
        avatarEmoji: u.avatarEmoji,
        avatarImage: buildAvatarUrl(u.username, u.avatarImage),
        wins: u.wins,
        losses: u.losses,
        draws: u.draws,
        matchesPlayed: u.matchesPlayed,
        totalScore: u.totalScore,
        bestMatchScore: u.bestMatchScore,
        longestWord: u.longestWord,
        currentStreak: u.currentStreak,
        bestStreak: u.bestStreak,
        dailyStreak: u.dailyStreak,
        lastSeenAt: u.lastSeenAt.toISOString(),
        createdAt: u.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("Failed to fetch admin users:", err);
    res.status(500).json({ error: "Could not load users list." });
  }
});

adminRouter.get("/matches", async (req, res) => {
  try {
    const rawLimit = Number(req.query.limit ?? 40);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 40;

    const matches = await prisma.match.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        participants: {
          orderBy: { seatOrder: "asc" },
          select: {
            playerName: true,
            score: true,
            wordsCount: true,
            isWinner: true,
            forfeited: true,
          },
        },
      },
    });

    res.set("Cache-Control", "no-store").json({
      matches: matches.map((m) => ({
        id: m.id,
        roomCode: m.roomCode,
        player1Name: m.player1Name,
        player2Name: m.player2Name,
        player1Score: m.player1Score,
        player2Score: m.player2Score,
        winnerName: m.winnerName,
        totalWords: m.totalWords,
        durationSeconds: m.durationSeconds,
        endReason: m.endReason,
        createdAt: m.createdAt.toISOString(),
        participants: m.participants,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch admin matches:", err);
    res.status(500).json({ error: "Could not load recent matches." });
  }
});

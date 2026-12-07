import { Router } from "express";
import {
  type AuthenticatedRequest,
  normalizeUsername,
  requireAuth,
  resolveUserFromCookieHeader,
  sanitizeUser,
} from "../lib/auth.js";
import { prisma } from "../lib/services.js";

export const usersRouter = Router();

usersRouter.get("/history", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rawLimit = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.floor(rawLimit))) : 20;

    const participations = await prisma.matchParticipant.findMany({
      where: { userId },
      orderBy: { match: { createdAt: "desc" } },
      take: limit,
      include: {
        match: {
          include: {
            participants: {
              orderBy: { seatOrder: "asc" },
            },
          },
        },
      },
    });

    const history = participations.map((p) => ({
      id: p.match.id,
      roomCode: p.match.roomCode,
      winnerName: p.match.winnerName,
      durationSeconds: p.match.durationSeconds,
      endReason: p.match.endReason,
      totalWords: p.match.totalWords,
      createdAt: p.match.createdAt.toISOString(),
      participants: p.match.participants.map((mp) => ({
        userId: mp.userId,
        playerName: mp.playerName,
        seatOrder: mp.seatOrder,
        score: mp.score,
        wordsCount: mp.wordsCount,
        isWinner: mp.isWinner,
        forfeited: mp.forfeited,
        tabStrikes: mp.tabStrikes,
      })),
      words: Array.isArray(p.match.wordsJson) ? p.match.wordsJson : [],
    }));

    res.set("Cache-Control", "no-store").json({ history });
  } catch (err) {
    console.error("Failed to fetch match history:", err);
    res.status(500).json({ error: "Could not load match history." });
  }
});

usersRouter.get("/leaderboard", async (req, res) => {
  try {
    const scope = req.query.scope === "friends" ? "friends" : "global";
    const viewer = await resolveUserFromCookieHeader(req.headers.cookie);

    if (scope === "friends") {
      if (!viewer) {
        res.status(401).json({ error: "Log in to view your friends leaderboard." });
        return;
      }

      const links = await prisma.friendship.findMany({
        where: {
          status: "ACCEPTED",
          OR: [{ requesterId: viewer.id }, { addresseeId: viewer.id }],
        },
      });
      const ids = new Set<string>([viewer.id]);
      for (const l of links) {
        ids.add(l.requesterId === viewer.id ? l.addresseeId : l.requesterId);
      }

      const users = await prisma.user.findMany({
        where: { id: { in: Array.from(ids) } },
        orderBy: [{ wins: "desc" }, { totalScore: "desc" }, { bestStreak: "desc" }],
        take: 25,
      });

      res.set("Cache-Control", "no-store").json({ leaderboard: users.map(sanitizeUser) });
      return;
    }

    const users = await prisma.user.findMany({
      where: { matchesPlayed: { gt: 0 } },
      orderBy: [{ wins: "desc" }, { totalScore: "desc" }, { bestStreak: "desc" }],
      take: 25,
    });

    res.set("Cache-Control", "no-store").json({ leaderboard: users.map(sanitizeUser) });
  } catch (err) {
    console.error("Failed to fetch leaderboard:", err);
    res.status(500).json({ error: "Could not load leaderboard." });
  }
});

usersRouter.get("/:username", async (req, res) => {
  try {
    const username = normalizeUsername(req.params.username);
    if (!username) {
      res.status(400).json({ error: "Invalid username." });
      return;
    }

    const target = await prisma.user.findUnique({ where: { username } });
    if (!target) {
      res.status(404).json({ error: "User not found." });
      return;
    }

    res.json({ user: sanitizeUser(target) });
  } catch (err) {
    console.error("Failed to fetch user profile:", err);
    res.status(500).json({ error: "Could not load profile." });
  }
});

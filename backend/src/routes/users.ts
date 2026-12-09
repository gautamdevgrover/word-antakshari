import { Router } from "express";
import {
  ALLOWED_AVATAR_EMOJIS,
  AVATAR_COLORS,
  type AuthenticatedRequest,
  normalizeUsername,
  requireAuth,
  resolveUserFromCookieHeader,
  sanitizeUser,
  validateDisplayName,
} from "../lib/auth.js";
import { resolveUserLivePresence } from "../lib/gameState.js";
import { prisma } from "../lib/services.js";

export const usersRouter = Router();

const ALLOWED_COLOR_SET = new Set<string>(AVATAR_COLORS);
const ALLOWED_EMOJI_SET = new Set<string>(ALLOWED_AVATAR_EMOJIS);
const DATA_URL_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_IMAGE_CHARS = 140_000;

async function fetchUserMatchHistory(userId: string, limit: number) {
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

  return participations.map((p) => ({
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
}

usersRouter.get("/history", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rawLimit = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.floor(rawLimit))) : 20;
    const history = await fetchUserMatchHistory(userId, limit);

    res.set("Cache-Control", "no-store").json({ history });
  } catch (err) {
    console.error("Failed to fetch match history:", err);
    res.status(500).json({ error: "Could not load match history." });
  }
});

usersRouter.put("/me/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const body = req.body ?? {};
    const updateData: {
      displayName?: string;
      avatarColor?: string;
      avatarEmoji?: string | null;
      avatarImage?: string | null;
    } = {};

    if (body.displayName !== undefined) {
      if (typeof body.displayName !== "string") {
        res.status(400).json({ error: "Invalid display name." });
        return;
      }
      const cleanName = body.displayName.trim();
      const err = validateDisplayName(cleanName);
      if (err) {
        res.status(400).json({ error: err });
        return;
      }
      updateData.displayName = cleanName;
    }

    if (body.avatarColor !== undefined) {
      if (typeof body.avatarColor !== "string" || !ALLOWED_COLOR_SET.has(body.avatarColor)) {
        res.status(400).json({ error: "Invalid avatar color." });
        return;
      }
      updateData.avatarColor = body.avatarColor;
    }

    if (body.avatarEmoji !== undefined) {
      if (body.avatarEmoji === null || body.avatarEmoji === "") {
        updateData.avatarEmoji = null;
      } else if (typeof body.avatarEmoji === "string" && ALLOWED_EMOJI_SET.has(body.avatarEmoji)) {
        updateData.avatarEmoji = body.avatarEmoji;
      } else {
        res.status(400).json({ error: "Invalid avatar icon." });
        return;
      }
    }

    if (body.avatarImage !== undefined) {
      if (body.avatarImage === null || body.avatarImage === "") {
        updateData.avatarImage = null;
      } else if (
        typeof body.avatarImage === "string" &&
        body.avatarImage.length <= MAX_AVATAR_IMAGE_CHARS &&
        DATA_URL_IMAGE_RE.test(body.avatarImage)
      ) {
        updateData.avatarImage = body.avatarImage;
      } else {
        res.status(400).json({
          error: "Profile photo must be a valid JPEG, PNG, or WebP image under 100KB.",
        });
        return;
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updateData,
    });

    res.set("Cache-Control", "no-store").json({ user: sanitizeUser(updated) });
  } catch (err) {
    console.error("Failed to update user profile:", err);
    res.status(500).json({ error: "Could not save profile changes." });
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

usersRouter.get("/:username/avatar", async (req, res) => {
  try {
    const username = normalizeUsername(req.params.username);
    if (!username) {
      res.status(400).end();
      return;
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: { avatarImage: true },
    });
    if (!user?.avatarImage) {
      res.status(404).end();
      return;
    }

    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      user.avatarImage
    );
    if (!match || !match[1] || !match[2]) {
      res.status(404).end();
      return;
    }

    const mime = match[1] === "image/jpg" ? "image/jpeg" : match[1];
    const buf = Buffer.from(match[2], "base64");
    res
      .set("Content-Type", mime)
      .set("Cache-Control", "public, max-age=86400")
      .send(buf);
  } catch (err) {
    console.error("Failed to serve user avatar:", err);
    res.status(500).end();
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

    const [viewer, history, presence] = await Promise.all([
      resolveUserFromCookieHeader(req.headers.cookie),
      fetchUserMatchHistory(target.id, 15),
      resolveUserLivePresence(target.id),
    ]);

    let relation: "self" | "friends" | "outgoing" | "incoming" | "none" = "none";
    let friendshipId: string | null = null;

    if (viewer) {
      if (viewer.id === target.id) {
        relation = "self";
      } else {
        const link = await prisma.friendship.findFirst({
          where: {
            OR: [
              { requesterId: viewer.id, addresseeId: target.id },
              { requesterId: target.id, addresseeId: viewer.id },
            ],
          },
        });
        if (link) {
          friendshipId = link.id;
          if (link.status === "ACCEPTED") {
            relation = "friends";
          } else if (link.requesterId === viewer.id) {
            relation = "outgoing";
          } else {
            relation = "incoming";
          }
        }
      }
    }

    res.set("Cache-Control", "no-store").json({
      user: sanitizeUser(target),
      history,
      presence,
      relation,
      friendshipId,
    });
  } catch (err) {
    console.error("Failed to fetch user profile:", err);
    res.status(500).json({ error: "Could not load profile." });
  }
});

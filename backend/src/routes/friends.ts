import { Router } from "express";
import { type AuthenticatedRequest, normalizeUsername, requireAuth } from "../lib/auth.js";
import { resolveUserLivePresence } from "../lib/gameState.js";
import { prisma } from "../lib/services.js";

export const friendsRouter = Router();

friendsRouter.use(requireAuth);

friendsRouter.get("/", async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const rows = await prisma.friendship.findMany({
      where: {
        OR: [{ requesterId: me.id }, { addresseeId: me.id }],
      },
      include: {
        requester: true,
        addressee: true,
      },
      orderBy: { updatedAt: "desc" },
    });

    const incomingRequests = [];
    const outgoingRequests = [];

    const acceptedEntries: Array<{
      row: (typeof rows)[number];
      other: (typeof rows)[number]["requester"];
    }> = [];

    for (const row of rows) {
      const other = row.requesterId === me.id ? row.addressee : row.requester;
      if (row.status === "ACCEPTED") {
        acceptedEntries.push({ row, other });
      } else if (row.addresseeId === me.id) {
        incomingRequests.push({
          friendshipId: row.id,
          createdAt: row.createdAt.toISOString(),
          user: {
            id: other.id,
            username: other.username,
            displayName: other.displayName,
            avatarColor: other.avatarColor,
            avatarEmoji: other.avatarEmoji ?? null,
            avatarImage: other.avatarImage ?? null,
            wins: other.wins,
            matchesPlayed: other.matchesPlayed,
          },
        });
      } else {
        outgoingRequests.push({
          friendshipId: row.id,
          createdAt: row.createdAt.toISOString(),
          user: {
            id: other.id,
            username: other.username,
            displayName: other.displayName,
            avatarColor: other.avatarColor,
            avatarEmoji: other.avatarEmoji ?? null,
            avatarImage: other.avatarImage ?? null,
            wins: other.wins,
            matchesPlayed: other.matchesPlayed,
          },
        });
      }
    }

    const presences = await Promise.all(
      acceptedEntries.map(({ other }) => resolveUserLivePresence(other.id))
    );
    const friends = acceptedEntries.map(({ row, other }, idx) => {
      const presence = presences[idx]!;
      return {
        friendshipId: row.id,
        id: other.id,
        username: other.username,
        displayName: other.displayName,
        avatarColor: other.avatarColor,
        avatarEmoji: other.avatarEmoji ?? null,
        avatarImage: other.avatarImage ?? null,
        wins: other.wins,
        matchesPlayed: other.matchesPlayed,
        bestStreak: other.bestStreak,
        online: presence.online,
        roomCode: presence.roomCode,
        roomStatus: presence.roomStatus,
        lastSeenAt: other.lastSeenAt ? other.lastSeenAt.toISOString() : null,
      };
    });

    // Sort online friends first, then most recently seen, then alphabetically
    friends.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      const aSeen = a.lastSeenAt ? Date.parse(a.lastSeenAt) : 0;
      const bSeen = b.lastSeenAt ? Date.parse(b.lastSeenAt) : 0;
      if (bSeen !== aSeen) return bSeen - aSeen;
      return a.displayName.localeCompare(b.displayName);
    });

    res.set("Cache-Control", "no-store").json({
      friends,
      incomingRequests,
      outgoingRequests,
    });
  } catch (err) {
    console.error("Failed to list friends:", err);
    res.status(500).json({ error: "Could not load friends." });
  }
});

friendsRouter.get("/search", async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim().replace(/^@+/, "") : "";
    if (rawQ.length < 2) {
      res.json({ users: [] });
      return;
    }

    const matches = await prisma.user.findMany({
      where: {
        id: { not: me.id },
        OR: [
          { username: { contains: rawQ.toLowerCase(), mode: "insensitive" } },
          { displayName: { contains: rawQ, mode: "insensitive" } },
        ],
      },
      take: 15,
      orderBy: [{ wins: "desc" }, { username: "asc" }],
    });

    const matchIds = matches.map((u) => u.id);
    const relations = matchIds.length
      ? await prisma.friendship.findMany({
          where: {
            OR: [
              { requesterId: me.id, addresseeId: { in: matchIds } },
              { addresseeId: me.id, requesterId: { in: matchIds } },
            ],
          },
        })
      : [];

    const relMap = new Map<string, { relation: "friends" | "outgoing" | "incoming"; friendshipId: string }>();
    for (const r of relations) {
      const otherId = r.requesterId === me.id ? r.addresseeId : r.requesterId;
      if (r.status === "ACCEPTED") {
        relMap.set(otherId, { relation: "friends", friendshipId: r.id });
      } else if (r.requesterId === me.id) {
        relMap.set(otherId, { relation: "outgoing", friendshipId: r.id });
      } else {
        relMap.set(otherId, { relation: "incoming", friendshipId: r.id });
      }
    }

    const users = matches.map((u) => {
      const rel = relMap.get(u.id);
      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        avatarEmoji: u.avatarEmoji ?? null,
        avatarImage: u.avatarImage ?? null,
        wins: u.wins,
        matchesPlayed: u.matchesPlayed,
        relation: rel?.relation || "none",
        friendshipId: rel?.friendshipId || null,
      };
    });

    res.set("Cache-Control", "no-store").json({ users });
  } catch (err) {
    console.error("Failed to search users:", err);
    res.status(500).json({ error: "Could not search players." });
  }
});

friendsRouter.post("/request", async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const targetUserId = typeof req.body?.targetUserId === "string" ? req.body.targetUserId.trim() : "";
    const username = normalizeUsername(req.body?.username);

    const target = targetUserId
      ? await prisma.user.findUnique({ where: { id: targetUserId } })
      : username
      ? await prisma.user.findUnique({ where: { username } })
      : null;

    if (!target) {
      res.status(404).json({ error: "Player not found." });
      return;
    }
    if (target.id === me.id) {
      res.status(400).json({ error: "You cannot send a friend request to yourself." });
      return;
    }

    const existing = await prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: me.id, addresseeId: target.id },
          { requesterId: target.id, addresseeId: me.id },
        ],
      },
    });

    if (existing) {
      if (existing.status === "ACCEPTED") {
        res.status(409).json({ error: "You are already friends!" });
        return;
      }
      if (existing.requesterId === target.id) {
        // Mutual request: auto-accept incoming request!
        const accepted = await prisma.friendship.update({
          where: { id: existing.id },
          data: { status: "ACCEPTED" },
        });
        res.json({ status: "ACCEPTED", friendshipId: accepted.id });
        return;
      }
      res.status(409).json({ error: "Friend request already sent." });
      return;
    }

    const created = await prisma.friendship.create({
      data: {
        requesterId: me.id,
        addresseeId: target.id,
        status: "PENDING",
      },
    });
    res.status(201).json({ status: "PENDING", friendshipId: created.id });
  } catch (err) {
    console.error("Friend request error:", err);
    res.status(500).json({ error: "Could not send friend request." });
  }
});

friendsRouter.post("/respond", async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const friendshipId = typeof req.body?.friendshipId === "string" ? req.body.friendshipId : "";
    const accept = Boolean(req.body?.accept);

    const existing = await prisma.friendship.findUnique({ where: { id: friendshipId } });
    if (!existing || existing.addresseeId !== me.id || existing.status !== "PENDING") {
      res.status(404).json({ error: "Friend request not found." });
      return;
    }

    if (!accept) {
      await prisma.friendship.delete({ where: { id: friendshipId } });
      res.json({ status: "DECLINED" });
      return;
    }

    await prisma.friendship.update({
      where: { id: friendshipId },
      data: { status: "ACCEPTED" },
    });
    res.json({ status: "ACCEPTED" });
  } catch (err) {
    console.error("Respond friend request error:", err);
    res.status(500).json({ error: "Could not respond to friend request." });
  }
});

friendsRouter.delete("/:friendUserId", async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const friendUserId = typeof req.params.friendUserId === "string" ? req.params.friendUserId : "";
    if (!friendUserId) {
      res.status(400).json({ error: "Invalid friend user ID." });
      return;
    }

    await prisma.friendship.deleteMany({
      where: {
        OR: [
          { requesterId: me.id, addresseeId: friendUserId },
          { requesterId: friendUserId, addresseeId: me.id },
        ],
      },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("Remove friend error:", err);
    res.status(500).json({ error: "Could not remove friend." });
  }
});

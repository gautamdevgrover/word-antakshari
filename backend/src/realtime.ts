import { randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { Server, Socket } from "socket.io";
import { config } from "./config.js";
import {
  buildAvatarUrl,
  resolveUserFromCookieHeader,
  resolveUserFromSocketToken,
} from "./lib/auth.js";
import { getLiveMatchSummaries, getRoomState } from "./lib/gameState.js";
import {
  addSpectator,
  getOnlineUserCount,
  getRoomSpectatorCount,
  getRoomSpectators,
  getSpectatorForSocket,
  getUserActiveSockets,
  registerUserSocket,
  removeSpectator,
  setSocketRoom,
  unregisterUserSocket,
} from "./lib/presence.js";

const ALLOWED_SPECTATOR_CHEERS = new Set(["🔥", "👏", "🤯", "❤️", "🎉", "⚡"]);
import { prisma } from "./lib/services.js";
import {
  createRoom,
  createBotRoom,
  createQuickMatchRoom,
  addBotToRoom,
  removeBotFromRoom,
  updateMatchDuration,
  updateMaxPlayers,
  joinRoom,
  rejoinRoom,
  startMatch,
  submitWord,
  restartMatch,
  offerDraw,
  respondDraw,
  quitMatch,
  handleDisconnect,
  type RoomAuthUser,
} from "./lib/gameEngine.js";
import { cancelBotTurn, scheduleBotTurnIfNeeded } from "./lib/botEngine.js";
import type { RoomState } from "./lib/types.js";

export function isAllowedOrigin(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  if (origin === config.origin) return true;

  try {
    const url = new URL(origin);

    // Legitimate same-origin request forwarded by proxy (Origin host matches Host header)
    if (hostHeader && url.host.toLowerCase() === hostHeader.toLowerCase()) {
      return true;
    }

    // Localhost / Loopback
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      return true;
    }

    // Vercel frontend deployments (production & preview links)
    if (url.protocol === "https:" && url.hostname.endsWith(".vercel.app")) {
      return true;
    }

    // Local network IPs for phones playing over Wi-Fi (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
    const hostname = url.hostname;
    if (
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostname)
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function attachRealtime(server: HttpServer) {
  const io = new Server(server, {
    cors: {
      origin: (requestOrigin, callback) => {
        callback(null, isAllowedOrigin(requestOrigin));
      },
      credentials: true,
      methods: ["GET", "POST"],
    },
    allowRequest: (request, callback) => {
      callback(null, isAllowedOrigin(request.headers.origin, request.headers.host));
    },
    maxHttpBufferSize: 32 * 1024,
  });

  const lastBroadcastStatusByRoom = new Map<string, RoomState["status"]>();
  const lastSeenWriteByUser = new Map<string, number>();

  interface QuickMatchEntry {
    socketId: string;
    userId: string;
    playerName: string;
    authUser: RoomAuthUser;
    joinedAt: number;
  }
  const quickMatchQueue: QuickMatchEntry[] = [];

  const pruneQuickMatchQueue = () => {
    for (let i = quickMatchQueue.length - 1; i >= 0; i--) {
      if (!io.sockets.sockets.has(quickMatchQueue[i]!.socketId)) {
        quickMatchQueue.splice(i, 1);
      }
    }
  };

  const emitQuickMatchCount = (targetSocket?: Socket) => {
    pruneQuickMatchQueue();
    const payload = { count: quickMatchQueue.length };
    if (targetSocket) {
      targetSocket.emit("quickmatch:queue-count", payload);
    } else {
      io.emit("quickmatch:queue-count", payload);
    }
  };

  const removeFromQuickMatchQueue = (socketId: string, broadcast = true): boolean => {
    const before = quickMatchQueue.length;
    for (let i = quickMatchQueue.length - 1; i >= 0; i--) {
      if (quickMatchQueue[i]!.socketId === socketId) {
        quickMatchQueue.splice(i, 1);
      }
    }
    const changed = quickMatchQueue.length !== before;
    if (changed && broadcast) {
      emitQuickMatchCount();
    }
    return changed;
  };

  const touchUserLastSeen = (userId: string, force = false) => {
    const now = Date.now();
    const prev = lastSeenWriteByUser.get(userId) || 0;
    if (!force && now - prev < 60_000) return;
    lastSeenWriteByUser.set(userId, now);
    void prisma.user
      .update({ where: { id: userId }, data: { lastSeenAt: new Date(now) } })
      .catch(() => {});
  };

  const withSpectatorCount = (room: RoomState): RoomState => {
    const spectators = getRoomSpectators(room.roomCode);
    return {
      ...room,
      spectatorCount: spectators.length,
      spectators,
    };
  };

  const emitLiveRoomsList = async (targetSocket?: Socket) => {
    try {
      const matches = await getLiveMatchSummaries();
      if (targetSocket) {
        targetSocket.emit("rooms:live", { matches });
      } else {
        io.emit("rooms:live", { matches });
      }
    } catch (err) {
      console.error("Failed to emit live rooms list:", err);
    }
  };

  io.on("connection", async (socket: Socket) => {
    let lastChatAt = 0;
    let lastWordSubmitAt = 0;
    let lastCheerAt = 0;
    let lastVoiceAudioAt = 0;
    let activeVoiceMeta: { roomCode: string; playerId: string } | null = null;

    const rawSocketToken =
      typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : undefined;
    const sessionUser =
      (await resolveUserFromCookieHeader(socket.handshake.headers.cookie).catch(() => null)) ||
      (rawSocketToken
        ? await resolveUserFromSocketToken(rawSocketToken).catch(() => null)
        : null);
    const authUser: RoomAuthUser | null = sessionUser
      ? {
          id: sessionUser.id,
          username: sessionUser.username,
          displayName: sessionUser.displayName,
          avatarColor: sessionUser.avatarColor,
          avatarEmoji: sessionUser.avatarEmoji ?? null,
          avatarUrl: buildAvatarUrl(sessionUser.username, sessionUser.avatarImage),
        }
      : null;
    if (sessionUser) {
      registerUserSocket(sessionUser.id, socket.id);
      touchUserLastSeen(sessionUser.id);
      socket.use((_packet, next) => {
        touchUserLastSeen(sessionUser.id);
        next();
      });
      void emitLiveRoomsList(socket);
      emitQuickMatchCount(socket);
      io.emit("lobby:stats", { onlinePlayers: getOnlineUserCount() });
    }

    const leaveSpectating = async () => {
      const prevCode = removeSpectator(socket.id);
      if (!prevCode) return;
      const stillPlayer = await getRoomState(prevCode)
        .then((r) => Boolean(r?.players.some((p) => p.socketId === socket.id)))
        .catch(() => false);
      if (!stillPlayer) {
        socket.leave(prevCode);
      }
      const spectators = getRoomSpectators(prevCode);
      io.to(prevCode).emit("room:spectators", {
        roomCode: prevCode,
        spectatorCount: spectators.length,
        spectators,
      });
      void emitLiveRoomsList();
    };

    const resolveFreshRoomAuthUser = async (): Promise<RoomAuthUser | null> => {
      if (!authUser) return null;
      const fresh = await prisma.user
        .findUnique({
          where: { id: authUser.id },
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarColor: true,
            avatarEmoji: true,
            avatarImage: true,
          },
        })
        .catch(() => null);
      if (!fresh) return authUser;
      return {
        id: fresh.id,
        username: fresh.username,
        displayName: fresh.displayName,
        avatarColor: fresh.avatarColor,
        avatarEmoji: fresh.avatarEmoji ?? null,
        avatarUrl: buildAvatarUrl(fresh.username, fresh.avatarImage),
      };
    };

    const broadcastRoom = (updatedRoom: RoomState) => {
      const payload = withSpectatorCount(updatedRoom);
      io.to(updatedRoom.roomCode).emit("room:updated", payload);

      const prevStatus = lastBroadcastStatusByRoom.get(updatedRoom.roomCode);
      if (prevStatus !== updatedRoom.status) {
        lastBroadcastStatusByRoom.set(updatedRoom.roomCode, updatedRoom.status);
        if (updatedRoom.status === "active" || prevStatus === "active") {
          void emitLiveRoomsList();
        }
      }

      const roomHasBot = Boolean(updatedRoom.isSoloBot || updatedRoom.players.some((p) => p.isBot));
      if (roomHasBot && updatedRoom.status === "active") {
        void scheduleBotTurnIfNeeded(updatedRoom, io, broadcastRoom);
      } else if (roomHasBot) {
        cancelBotTurn(updatedRoom.roomCode);
      }
    };

    socket.on(
      "room:create",
      async ({
        playerName,
        matchDurationSeconds,
        maxPlayers,
      }: {
        playerName: string;
        matchDurationSeconds?: number;
        maxPlayers?: number;
      }) => {
        try {
          if (!authUser) {
            socket.emit("game:error", {
              message: "Please sign in or create an account to play.",
            });
            return;
          }
          const freshAuthUser = await resolveFreshRoomAuthUser();
          removeFromQuickMatchQueue(socket.id);
          await leaveSpectating();
          const { room, player, reconnectToken } = await createRoom(
            playerName,
            socket.id,
            matchDurationSeconds,
            maxPlayers,
            freshAuthUser
          );
          socket.join(room.roomCode);
          setSocketRoom(socket.id, room.roomCode);
          const decorated = withSpectatorCount(room);
          socket.emit("room:created", { room: decorated, player, reconnectToken });
          io.to(room.roomCode).emit("room:updated", decorated);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to create room";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:create-bot",
      async ({
        playerName,
        matchDurationSeconds,
        botDifficulty,
      }: {
        playerName: string;
        matchDurationSeconds?: number;
        botDifficulty?: string;
      }) => {
        try {
          if (!authUser) {
            socket.emit("game:error", {
              message: "Please sign in or create an account to play.",
            });
            return;
          }
          const freshAuthUser = await resolveFreshRoomAuthUser();
          removeFromQuickMatchQueue(socket.id);
          await leaveSpectating();
          const { room, player, reconnectToken } = await createBotRoom(
            playerName,
            socket.id,
            matchDurationSeconds,
            botDifficulty,
            freshAuthUser,
            broadcastRoom
          );
          socket.join(room.roomCode);
          setSocketRoom(socket.id, room.roomCode);
          socket.emit("room:created", { room: withSpectatorCount(room), player, reconnectToken });
          broadcastRoom(room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to start solo bot match";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:update-duration",
      async ({
        roomCode,
        matchDurationSeconds,
      }: {
        roomCode: string;
        matchDurationSeconds: number;
      }) => {
        try {
          const room = await updateMatchDuration(roomCode, socket.id, matchDurationSeconds);
          io.to(room.roomCode).emit("room:updated", room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to update match duration";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:update-max-players",
      async ({ roomCode, maxPlayers }: { roomCode: string; maxPlayers: number }) => {
        try {
          const room = await updateMaxPlayers(roomCode, socket.id, maxPlayers);
          io.to(room.roomCode).emit("room:updated", room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to update player limit";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:add-bot",
      async ({ roomCode, botDifficulty }: { roomCode: string; botDifficulty?: string }) => {
        try {
          const room = await addBotToRoom(roomCode, socket.id, botDifficulty);
          io.to(room.roomCode).emit("room:updated", room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to add Bot";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:remove-bot",
      async ({ roomCode, botPlayerId }: { roomCode: string; botPlayerId: string }) => {
        try {
          const room = await removeBotFromRoom(roomCode, socket.id, botPlayerId);
          io.to(room.roomCode).emit("room:updated", room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to remove Bot";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:join",
      async ({ roomCode, playerName }: { roomCode: string; playerName: string }) => {
        try {
          if (!authUser) {
            socket.emit("game:error", {
              message: "Please sign in or create an account to play.",
            });
            return;
          }
          const freshAuthUser = await resolveFreshRoomAuthUser();
          removeFromQuickMatchQueue(socket.id);
          await leaveSpectating();
          const { room, player, reconnectToken } = await joinRoom(
            roomCode,
            playerName,
            socket.id,
            freshAuthUser
          );
          socket.join(room.roomCode);
          setSocketRoom(socket.id, room.roomCode);
          const decorated = withSpectatorCount(room);
          socket.emit("room:joined", { room: decorated, player, reconnectToken });
          io.to(room.roomCode).emit("room:updated", decorated);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to join room";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on(
      "room:rejoin",
      async ({
        roomCode,
        playerId,
        reconnectToken,
      }: {
        roomCode: string;
        playerId: string;
        reconnectToken?: string;
      }) => {
        try {
          if (!authUser || typeof roomCode !== "string" || typeof playerId !== "string") {
            socket.emit("room:rejoin-failed");
            return;
          }
          const freshAuthUser = await resolveFreshRoomAuthUser();
          const result = await rejoinRoom(
            roomCode,
            playerId,
            typeof reconnectToken === "string" ? reconnectToken : "",
            socket.id,
            freshAuthUser
          );
          if (!result) {
            socket.emit("room:rejoin-failed");
            return;
          }
          await leaveSpectating();
          socket.join(result.room.roomCode);
          setSocketRoom(socket.id, result.room.roomCode);
          const decorated = withSpectatorCount(result.room);
          socket.emit("room:joined", {
            room: decorated,
            player: result.player,
            reconnectToken: typeof reconnectToken === "string" ? reconnectToken : undefined,
          });
          socket.to(result.room.roomCode).emit("room:updated", decorated);
          if (
            result.room.status === "active" &&
            (result.room.isSoloBot || result.room.players.some((p) => p.isBot))
          ) {
            void scheduleBotTurnIfNeeded(result.room, io, broadcastRoom);
          }
          if (result.room.status === "active") {
            void emitLiveRoomsList();
          }
        } catch (err) {
          console.error("Error rejoining room:", err);
          socket.emit("room:rejoin-failed");
        }
      }
    );

    socket.on("room:spectate", async ({ roomCode }: { roomCode: string }) => {
      try {
        if (!authUser) {
          socket.emit("game:error", {
            message: "Please sign in or create an account to spectate.",
          });
          return;
        }
        if (typeof roomCode !== "string" || !roomCode.trim()) {
          socket.emit("game:error", { message: "Enter a 5-letter room code to watch." });
          return;
        }

        const code = roomCode.trim().toUpperCase();
        const room = await getRoomState(code);
        if (!room) {
          socket.emit("game:error", { message: `Room "${code}" not found or has expired.` });
          return;
        }
        if (room.status === "waiting") {
          socket.emit("game:error", {
            message: `Match in #${code} hasn't started yet — tap Join to play!`,
          });
          return;
        }
        if (room.status === "game_over") {
          socket.emit("game:error", {
            message: `Match in #${code} has already finished.`,
          });
          return;
        }
        if (room.players.some((p) => p.userId === authUser.id && !p.forfeited)) {
          socket.emit("game:error", {
            message: "You are already a player in this match.",
          });
          return;
        }

        const freshUser = (await resolveFreshRoomAuthUser()) || authUser;
        removeFromQuickMatchQueue(socket.id);
        await leaveSpectating();
        socket.join(room.roomCode);
        addSpectator(room.roomCode, socket.id, {
          userId: freshUser.id,
          username: freshUser.username,
          displayName: freshUser.displayName,
          avatarColor: freshUser.avatarColor || "emerald",
          avatarEmoji: freshUser.avatarEmoji ?? null,
          avatarUrl: freshUser.avatarUrl ?? null,
        });

        const decorated = withSpectatorCount(room);
        socket.emit("room:spectating", { room: decorated });
        io.to(room.roomCode).emit("room:spectators", {
          roomCode: room.roomCode,
          spectatorCount: decorated.spectatorCount || 0,
          spectators: decorated.spectators || [],
        });
        void emitLiveRoomsList();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Could not spectate match";
        socket.emit("game:error", { message });
      }
    });

    socket.on("room:leave-spectate", async () => {
      try {
        await leaveSpectating();
      } catch (err) {
        console.error("Error leaving spectate:", err);
      }
    });

    socket.on(
      "spectator:cheer",
      async ({ roomCode, emoji }: { roomCode: string; emoji: string }) => {
        try {
          if (typeof roomCode !== "string" || typeof emoji !== "string") return;
          if (!ALLOWED_SPECTATOR_CHEERS.has(emoji)) return;

          const now = Date.now();
          if (now - lastCheerAt < 500) return;

          const code = roomCode.trim().toUpperCase();
          const spectator = getSpectatorForSocket(socket.id, code);
          if (!spectator) return;

          const room = await getRoomState(code);
          if (!room || room.status !== "active") return;

          lastCheerAt = now;
          io.to(code).emit("spectator:cheered", {
            id: randomUUID(),
            emoji,
            spectatorName: spectator.displayName,
            spectatorUsername: spectator.username,
            avatarColor: spectator.avatarColor,
            timestamp: now,
          });
        } catch (err) {
          console.error("Error handling spectator cheer:", err);
        }
      }
    );

    socket.on("quickmatch:join", async ({ playerName }: { playerName?: string } = {}) => {
      try {
        if (!authUser) {
          socket.emit("game:error", {
            message: "Please sign in or create an account to play.",
          });
          return;
        }

        const freshUser = (await resolveFreshRoomAuthUser()) || authUser;
        await leaveSpectating();

        // Remove any stale or duplicate entry for this socket or user before matching
        for (let i = quickMatchQueue.length - 1; i >= 0; i--) {
          const entry = quickMatchQueue[i]!;
          if (
            entry.socketId === socket.id ||
            entry.userId === freshUser.id ||
            !io.sockets.sockets.has(entry.socketId)
          ) {
            quickMatchQueue.splice(i, 1);
          }
        }

        const opponentIndex = quickMatchQueue.findIndex(
          (entry) => entry.userId !== freshUser.id && io.sockets.sockets.has(entry.socketId)
        );

        if (opponentIndex >= 0) {
          const opponent = quickMatchQueue.splice(opponentIndex, 1)[0]!;
          const opponentSocket = io.sockets.sockets.get(opponent.socketId);
          if (opponentSocket) {
            const cleanName =
              typeof playerName === "string" && playerName.trim()
                ? playerName.trim()
                : freshUser.displayName;

            const { room, player1, token1, player2, token2 } = await createQuickMatchRoom(
              {
                playerName: opponent.playerName,
                socketId: opponent.socketId,
                authUser: opponent.authUser,
              },
              {
                playerName: cleanName,
                socketId: socket.id,
                authUser: freshUser,
              },
              broadcastRoom,
              180
            );

            opponentSocket.join(room.roomCode);
            socket.join(room.roomCode);
            setSocketRoom(opponent.socketId, room.roomCode);
            setSocketRoom(socket.id, room.roomCode);

            const decorated = withSpectatorCount(room);
            opponentSocket.emit("room:joined", {
              room: decorated,
              player: player1,
              reconnectToken: token1,
            });
            socket.emit("room:joined", {
              room: decorated,
              player: player2,
              reconnectToken: token2,
            });

            broadcastRoom(room);
            emitQuickMatchCount();
            return;
          }
        }

        const cleanName =
          typeof playerName === "string" && playerName.trim()
            ? playerName.trim()
            : freshUser.displayName;
        const queuedAt = Date.now();
        quickMatchQueue.push({
          socketId: socket.id,
          userId: freshUser.id,
          playerName: cleanName,
          authUser: freshUser,
          joinedAt: queuedAt,
        });

        socket.emit("quickmatch:queued", {
          queuedAt,
          queueSize: quickMatchQueue.length,
        });
        emitQuickMatchCount();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Could not join Quick Match.";
        socket.emit("game:error", { message });
      }
    });

    socket.on("quickmatch:cancel", () => {
      removeFromQuickMatchQueue(socket.id);
      socket.emit("quickmatch:cancelled");
    });

    socket.on("game:start", async ({ roomCode }: { roomCode: string }) => {
      try {
        const room = await startMatch(roomCode, socket.id, broadcastRoom);
        broadcastRoom(room);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to start match";
        socket.emit("game:error", { message });
      }
    });

    socket.on(
      "word:submit",
      async ({ roomCode, word }: { roomCode: string; word: string }) => {
        try {
          const now = Date.now();
          if (now - lastWordSubmitAt < 450) {
            socket.emit("word:rejected", { reason: "Slow down! Wait a moment between guesses." });
            return;
          }
          lastWordSubmitAt = now;

          const result = await submitWord(roomCode, socket.id, word, broadcastRoom);
          socket.to(result.room.roomCode).emit("player:typing", {
            playerId: result.submittingPlayer.id,
            isTyping: false,
            draft: "",
          });
          io.to(result.room.roomCode).emit("word:accepted", {
            word: result.acceptedWord,
            score: result.score,
            speedBonus: result.speedBonus,
            nextLetter: result.nextLetter,
            submittingPlayer: result.submittingPlayer,
          });
          broadcastRoom(result.room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Invalid word";
          socket.emit("word:rejected", { reason: message });
        }
      }
    );

    socket.on("game:rematch", async ({ roomCode }: { roomCode: string }) => {
      try {
        const room = await restartMatch(roomCode, socket.id, broadcastRoom);
        broadcastRoom(room);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to restart match";
        socket.emit("game:error", { message });
      }
    });

    socket.on("draw:offer", async ({ roomCode }: { roomCode: string }) => {
      try {
        const room = await offerDraw(roomCode, socket.id);
        io.to(room.roomCode).emit("room:updated", withSpectatorCount(room));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to offer draw";
        socket.emit("game:error", { message });
      }
    });

    socket.on(
      "draw:respond",
      async ({ roomCode, accept }: { roomCode: string; accept: boolean }) => {
        try {
          const room = await respondDraw(roomCode, socket.id, Boolean(accept));
          broadcastRoom(room);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : "Failed to respond to draw offer";
          socket.emit("game:error", { message });
        }
      }
    );

    socket.on("match:quit", async ({ roomCode }: { roomCode: string }) => {
      try {
        const room = await quitMatch(roomCode, socket.id, broadcastRoom);
        if (room) {
          const quitter = room.players.find((p) => p.socketId === socket.id);
          if (quitter) {
            socket.to(room.roomCode).emit("player:typing", {
              playerId: quitter.id,
              isTyping: false,
              draft: "",
            });
          }
          broadcastRoom(room);
          socket.leave(room.roomCode);
          setSocketRoom(socket.id, null);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to exit match";
        socket.emit("game:error", { message });
      }
    });

    socket.on(
      "invite:send",
      async ({ targetUserId, roomCode }: { targetUserId: string; roomCode: string }) => {
        try {
          if (!sessionUser) {
            socket.emit("game:error", { message: "Please log in to invite friends." });
            return;
          }
          if (typeof targetUserId !== "string" || typeof roomCode !== "string") return;

          const room = await getRoomState(roomCode.trim().toUpperCase());
          if (!room || room.status !== "waiting") {
            socket.emit("game:error", { message: "Room is not open for invites." });
            return;
          }

          const inRoom = room.players.some((p) => p.socketId === socket.id);
          if (!inRoom) {
            socket.emit("game:error", { message: "Join the room first before inviting." });
            return;
          }

          const friendship = await prisma.friendship.findFirst({
            where: {
              status: "ACCEPTED",
              OR: [
                { requesterId: sessionUser.id, addresseeId: targetUserId },
                { requesterId: targetUserId, addresseeId: sessionUser.id },
              ],
            },
          });
          if (!friendship) {
            socket.emit("game:error", { message: "You can only invite accepted friends." });
            return;
          }

          const targetSockets = getUserActiveSockets(targetUserId);
          if (targetSockets.length === 0) {
            socket.emit("game:error", { message: "Friend is currently offline." });
            return;
          }

          const payload = {
            inviteId: randomUUID(),
            roomCode: room.roomCode,
            maxPlayers: room.maxPlayers,
            matchDurationSeconds: room.matchDurationSeconds,
            fromUser: {
              id: sessionUser.id,
              username: sessionUser.username,
              displayName: sessionUser.displayName,
              avatarColor: sessionUser.avatarColor,
            },
            timestamp: Date.now(),
          };

          for (const targetSid of targetSockets) {
            io.to(targetSid).emit("invite:received", payload);
          }
          socket.emit("invite:sent", { targetUserId, roomCode: room.roomCode });
        } catch (err) {
          console.error("Error sending invite:", err);
          socket.emit("game:error", { message: "Could not send invite." });
        }
      }
    );

    socket.on(
      "chat:send",
      async ({ roomCode, text }: { roomCode: string; text: string }) => {
        try {
          if (typeof roomCode !== "string" || typeof text !== "string") return;
          const cleanText = text.trim().slice(0, 40);
          if (!cleanText) return;

          const now = Date.now();
          if (now - lastChatAt < 450) return; // gentle anti-spam cooldown

          const room = await getRoomState(roomCode.trim().toUpperCase());
          if (!room) return;

          const sender = room.players.find((p) => p.socketId === socket.id);
          if (!sender) return;

          lastChatAt = now;
          io.to(room.roomCode).emit("chat:message", {
            id: randomUUID(),
            playerId: sender.id,
            playerName: sender.name,
            text: cleanText,
            timestamp: now,
          });
        } catch (err) {
          console.error("Error handling chat message:", err);
        }
      }
    );

    socket.on(
      "typing:status",
      async ({
        roomCode,
        isTyping,
        draft,
      }: {
        roomCode: string;
        isTyping: boolean;
        draft?: string;
      }) => {
        try {
          if (typeof roomCode !== "string") return;
          const room = await getRoomState(roomCode.trim().toUpperCase());
          if (!room || room.status !== "active") return;

          const sender =
            room.players.find((p) => p.socketId === socket.id) ||
            (authUser ? room.players.find((p) => p.userId === authUser.id) : undefined);
          if (!sender || sender.forfeited) return;

          if (!socket.rooms.has(room.roomCode)) {
            socket.join(room.roomCode);
          }

          const activeTyping = Boolean(isTyping);
          const cleanDraft =
            activeTyping &&
            sender.id === room.currentTurnPlayerId &&
            typeof draft === "string"
              ? draft.replace(/[^a-zA-Z]/g, "").toLowerCase().slice(0, 32)
              : "";

          io.to(room.roomCode).emit("player:typing", {
            playerId: sender.id,
            isTyping: activeTyping,
            draft: cleanDraft,
          });
        } catch (err) {
          console.error("Error handling typing status:", err);
        }
      }
    );

    socket.on(
      "voice:state",
      async ({ roomCode, isMicOn }: { roomCode: string; isMicOn: boolean }) => {
        try {
          if (typeof roomCode !== "string") return;
          const room = await getRoomState(roomCode.trim().toUpperCase());
          if (!room || room.status === "waiting") return;

          const sender =
            room.players.find((p) => p.socketId === socket.id) ||
            (authUser ? room.players.find((p) => p.userId === authUser.id) : undefined);
          if (!sender || sender.isBot || sender.forfeited) return;

          if (!socket.rooms.has(room.roomCode)) {
            socket.join(room.roomCode);
          }
          activeVoiceMeta = { roomCode: room.roomCode, playerId: sender.id };

          io.to(room.roomCode).emit("voice:state", {
            playerId: sender.id,
            isMicOn: Boolean(isMicOn),
          });
        } catch (err) {
          console.error("Error handling voice state:", err);
        }
      }
    );

    socket.on(
      "voice:audio",
      async ({ roomCode, pcm }: { roomCode: string; pcm: unknown }) => {
        try {
          const now = Date.now();
          if (now - lastVoiceAudioAt < 65) return; // cap at ~15 chunks/sec max
          if (typeof roomCode !== "string") return;
          const cleanCode = roomCode.trim().toUpperCase();

          let byteLength = 0;
          if (Buffer.isBuffer(pcm)) {
            byteLength = pcm.byteLength;
          } else if (pcm instanceof ArrayBuffer) {
            byteLength = pcm.byteLength;
          } else if (ArrayBuffer.isView(pcm)) {
            byteLength = pcm.byteLength;
          } else {
            return;
          }
          if (byteLength === 0 || byteLength > 16_384) return;

          if (!activeVoiceMeta || activeVoiceMeta.roomCode !== cleanCode) {
            const room = await getRoomState(cleanCode);
            if (!room || room.status === "waiting") return;
            const sender =
              room.players.find((p) => p.socketId === socket.id) ||
              (authUser ? room.players.find((p) => p.userId === authUser.id) : undefined);
            if (!sender || sender.isBot || sender.forfeited) return;
            activeVoiceMeta = { roomCode: room.roomCode, playerId: sender.id };
          }

          if (!socket.rooms.has(activeVoiceMeta.roomCode)) {
            socket.join(activeVoiceMeta.roomCode);
          }

          lastVoiceAudioAt = now;
          socket.to(activeVoiceMeta.roomCode).emit("voice:audio", {
            fromPlayerId: activeVoiceMeta.playerId,
            pcm,
          });
        } catch (err) {
          console.error("Error relaying voice audio:", err);
        }
      }
    );

    socket.on(
      "voice:signal",
      async ({
        roomCode,
        targetPlayerId,
        signal,
      }: {
        roomCode: string;
        targetPlayerId: string;
        signal: {
          type?: string;
          sdp?: string;
          candidate?: Record<string, unknown>;
        };
      }) => {
        try {
          if (typeof roomCode !== "string" || typeof targetPlayerId !== "string" || !signal) {
            return;
          }
          const room = await getRoomState(roomCode.trim().toUpperCase());
          if (!room || room.status === "waiting") return;

          const sender =
            room.players.find((p) => p.socketId === socket.id) ||
            (authUser ? room.players.find((p) => p.userId === authUser.id) : undefined);
          if (!sender || sender.isBot || sender.forfeited) return;

          const target = room.players.find(
            (p) => p.id === targetPlayerId && !p.isBot && !p.forfeited && p.connected && p.socketId
          );
          if (!target || target.id === sender.id) return;

          io.to(target.socketId).emit("voice:signal", {
            fromPlayerId: sender.id,
            signal,
          });
        } catch (err) {
          console.error("Error relaying voice signal:", err);
        }
      }
    );

    socket.on("disconnect", async () => {
      try {
        if (sessionUser) {
          const becameOffline = unregisterUserSocket(sessionUser.id, socket.id);
          if (becameOffline) {
            touchUserLastSeen(sessionUser.id, true);
            lastSeenWriteByUser.delete(sessionUser.id);
            io.emit("lobby:stats", { onlinePlayers: getOnlineUserCount() });
          }
        }
        removeFromQuickMatchQueue(socket.id);
        await leaveSpectating();
        const room = await handleDisconnect(socket.id);
        if (room) {
          const disconnectedPlayer = room.players.find((p) => p.socketId === socket.id);
          if (disconnectedPlayer) {
            socket.to(room.roomCode).emit("player:typing", {
              playerId: disconnectedPlayer.id,
              isTyping: false,
              draft: "",
            });
            socket.to(room.roomCode).emit("voice:state", {
              playerId: disconnectedPlayer.id,
              isMicOn: false,
            });
          }
          if (room.isSoloBot || room.players.some((p) => p.isBot)) {
            const hasConnectedHuman = room.players.some((p) => !p.isBot && !p.forfeited && p.connected);
            if (!hasConnectedHuman) {
              cancelBotTurn(room.roomCode);
            }
          }
          io.to(room.roomCode).emit("room:updated", withSpectatorCount(room));
          if (room.status === "active") {
            void emitLiveRoomsList();
          }
        }
      } catch (err) {
        console.error("Error on socket disconnect:", err);
      }
    });
  });

  return io;
}

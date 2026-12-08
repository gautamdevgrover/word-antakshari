"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import type {
  BotDifficulty,
  ChatMessage,
  MatchDurationSeconds,
  MaxPlayersOption,
  Player,
  RoomInvitePayload,
  RoomState,
} from "../types/game";

const SESSION_KEY = "word_antakshari_session";

interface SavedSession {
  roomCode: string;
  playerId: string;
  reconnectToken?: string;
}

function saveSession(roomCode: string, playerId: string, reconnectToken?: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ roomCode, playerId, ...(reconnectToken ? { reconnectToken } : {}) })
    );
  } catch {
    // Ignore storage errors
  }
}

function readSession(): SavedSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSession>;
    if (parsed.roomCode && parsed.playerId) {
      return {
        roomCode: parsed.roomCode,
        playerId: parsed.playerId,
        ...(parsed.reconnectToken ? { reconnectToken: parsed.reconnectToken } : {}),
      };
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

function clearSession(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function useGameSocket(enabled: boolean, onMatchEnded?: () => void) {
  const socketRef = useRef<Socket | null>(null);
  const currentPlayerIdRef = useRef<string | null>(null);
  const currentRoomCodeRef = useRef<string | null>(null);
  const lastRoomMetaRef = useRef<{ turnId: string | null; status: string } | null>(null);
  const onMatchEndedRef = useRef(onMatchEnded);
  onMatchEndedRef.current = onMatchEnded;
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const [isConnected, setIsConnected] = useState(false);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestChatMessage, setLatestChatMessage] = useState<ChatMessage | null>(null);
  const [incomingInvite, setIncomingInvite] = useState<RoomInvitePayload | null>(null);
  const [typingDrafts, setTypingDrafts] = useState<Record<string, string>>({});
  const [rejectedEvent, setRejectedEvent] = useState<{ reason: string; id: number } | null>(null);
  const [lastAcceptedWord, setLastAcceptedWord] = useState<{
    word: string;
    score: number;
    speedBonus: number;
    nextLetter: string;
    playerId: string;
    playerName: string;
    id: number;
  } | null>(null);

  const clearOpponentTyping = useCallback((playerId?: string) => {
    if (playerId) {
      const existing = typingTimersRef.current.get(playerId);
      if (existing) {
        clearTimeout(existing);
        typingTimersRef.current.delete(playerId);
      }
      setTypingDrafts((prev) => {
        if (!(playerId in prev)) return prev;
        const next = { ...prev };
        delete next[playerId];
        return next;
      });
      return;
    }

    typingTimersRef.current.forEach((timer) => clearTimeout(timer));
    typingTimersRef.current.clear();
    setTypingDrafts({});
  }, []);

  useEffect(() => {
    if (!enabled) {
      socketRef.current = null;
      setIsConnected(false);
      setRoomState(null);
      setCurrentPlayer(null);
      setIncomingInvite(null);
      setLatestChatMessage(null);
      clearOpponentTyping();
      clearSession();
      currentPlayerIdRef.current = null;
      return;
    }

    const socket = io({
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
    });

    socketRef.current = socket;

    socket.on("connect", () => {
      setIsConnected(true);
      setErrorMessage(null);

      // Auto-rejoin saved room on page refresh or network drop
      const saved = readSession();
      if (saved) {
        const urlRoom = new URLSearchParams(window.location.search)
          .get("room")
          ?.trim()
          .toUpperCase();
        if (urlRoom && urlRoom !== saved.roomCode.toUpperCase()) {
          clearSession();
        } else {
          socket.emit("room:rejoin", {
            roomCode: saved.roomCode,
            playerId: saved.playerId,
            reconnectToken: saved.reconnectToken,
          });
        }
      }
    });

    socket.on("disconnect", () => {
      setIsConnected(false);
      clearOpponentTyping();
    });

    socket.on("connect_error", (err) => {
      console.error("Socket connection error:", err);
      setErrorMessage("Could not connect to game server. Retrying...");
    });

    socket.on(
      "room:created",
      ({
        room,
        player,
        reconnectToken,
      }: {
        room: RoomState;
        player: Player;
        reconnectToken?: string;
      }) => {
        currentPlayerIdRef.current = player.id;
        currentRoomCodeRef.current = room.roomCode;
        lastRoomMetaRef.current = {
          turnId: room.currentTurnPlayerId,
          status: room.status,
        };
        saveSession(room.roomCode, player.id, reconnectToken);
        setRoomState(room);
        setCurrentPlayer(player);
        setIncomingInvite(null);
        setLatestChatMessage(null);
        clearOpponentTyping();
        setErrorMessage(null);
        setRejectedEvent(null);
      }
    );

    socket.on(
      "room:joined",
      ({
        room,
        player,
        reconnectToken,
      }: {
        room: RoomState;
        player: Player;
        reconnectToken?: string;
      }) => {
        currentPlayerIdRef.current = player.id;
        currentRoomCodeRef.current = room.roomCode;
        lastRoomMetaRef.current = {
          turnId: room.currentTurnPlayerId,
          status: room.status,
        };
        saveSession(room.roomCode, player.id, reconnectToken ?? readSession()?.reconnectToken);
        setRoomState(room);
        setCurrentPlayer(player);
        setIncomingInvite(null);
        setLatestChatMessage(null);
        clearOpponentTyping();
        setErrorMessage(null);
        setRejectedEvent(null);
      }
    );

    socket.on("room:rejoin-failed", () => {
      clearSession();
      currentPlayerIdRef.current = null;
      currentRoomCodeRef.current = null;
      lastRoomMetaRef.current = null;
      setRoomState(null);
      setCurrentPlayer(null);
    });

    socket.on("invite:received", (invite: RoomInvitePayload) => {
      setIncomingInvite(invite);
    });

    socket.on("room:updated", (room: RoomState) => {
      const prevMeta = lastRoomMetaRef.current;
      currentRoomCodeRef.current = room.roomCode;
      lastRoomMetaRef.current = {
        turnId: room.currentTurnPlayerId,
        status: room.status,
      };

      if (prevMeta?.status === "game_over" && room.status === "active") {
        setLatestChatMessage(null);
      }
      if (prevMeta?.status !== "game_over" && room.status === "game_over") {
        onMatchEndedRef.current?.();
      }
      if (
        prevMeta?.turnId !== room.currentTurnPlayerId ||
        room.status !== "active"
      ) {
        clearOpponentTyping();
      }

      setRoomState(room);
      setCurrentPlayer((prev) => {
        if (!prev) return prev;
        const updated = room.players.find((p) => p.id === prev.id);
        return updated || prev;
      });
      setRejectedEvent(null);
    });

    socket.on(
      "player:typing",
      ({
        playerId,
        isTyping,
        draft,
      }: {
        playerId: string;
        isTyping: boolean;
        draft?: string;
      }) => {
        if (playerId === currentPlayerIdRef.current) return;
        const existing = typingTimersRef.current.get(playerId);
        if (existing) {
          clearTimeout(existing);
          typingTimersRef.current.delete(playerId);
        }
        setTypingDrafts((prev) => {
          if (!isTyping) {
            if (!(playerId in prev)) return prev;
            const next = { ...prev };
            delete next[playerId];
            return next;
          }
          const cleanDraft = typeof draft === "string" ? draft : "";
          if (prev[playerId] === cleanDraft) return prev;
          return { ...prev, [playerId]: cleanDraft };
        });
        if (isTyping) {
          const timer = setTimeout(() => {
            typingTimersRef.current.delete(playerId);
            setTypingDrafts((prev) => {
              if (!(playerId in prev)) return prev;
              const next = { ...prev };
              delete next[playerId];
              return next;
            });
          }, 5000);
          typingTimersRef.current.set(playerId, timer);
        }
      }
    );

    socket.on("chat:message", (msg: ChatMessage) => {
      setLatestChatMessage(msg);
    });

    socket.on(
      "word:accepted",
      (data: {
        word: string;
        score: number;
        speedBonus?: number;
        nextLetter: string;
        submittingPlayer: Player;
      }) => {
        if (data.submittingPlayer.id !== currentPlayerIdRef.current) {
          clearOpponentTyping(data.submittingPlayer.id);
        }
        setLastAcceptedWord({
          word: data.word,
          score: data.score,
          speedBonus: data.speedBonus || 0,
          nextLetter: data.nextLetter,
          playerId: data.submittingPlayer.id,
          playerName: data.submittingPlayer.name,
          id: Date.now() + Math.random(),
        });
        setRejectedEvent(null);
      }
    );

    socket.on("word:rejected", ({ reason }: { reason: string }) => {
      setRejectedEvent({ reason, id: Date.now() + Math.random() });
    });

    socket.on("game:error", ({ message }: { message: string }) => {
      setErrorMessage(message);
    });

    return () => {
      clearOpponentTyping();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, clearOpponentTyping]);

  const createRoom = useCallback(
    (
      playerName: string,
      matchDurationSeconds: MatchDurationSeconds = 300,
      maxPlayers: MaxPlayersOption = 2
    ) => {
      if (!socketRef.current) return;
      clearSession();
      setErrorMessage(null);
      setRejectedEvent(null);
      socketRef.current.emit("room:create", {
        playerName,
        matchDurationSeconds,
        maxPlayers,
      });
    },
    []
  );

  const createBotRoom = useCallback(
    (
      playerName: string,
      matchDurationSeconds: MatchDurationSeconds = 300,
      botDifficulty: BotDifficulty = "medium"
    ) => {
      if (!socketRef.current) return;
      clearSession();
      setErrorMessage(null);
      setRejectedEvent(null);
      socketRef.current.emit("room:create-bot", {
        playerName,
        matchDurationSeconds,
        botDifficulty,
      });
    },
    []
  );

  const updateMatchDuration = useCallback(
    (matchDurationSeconds: MatchDurationSeconds) => {
      if (!socketRef.current || !roomState) return;
      setErrorMessage(null);
      socketRef.current.emit("room:update-duration", {
        roomCode: roomState.roomCode,
        matchDurationSeconds,
      });
    },
    [roomState]
  );

  const updateMaxPlayers = useCallback(
    (maxPlayers: MaxPlayersOption) => {
      if (!socketRef.current || !roomState) return;
      setErrorMessage(null);
      socketRef.current.emit("room:update-max-players", {
        roomCode: roomState.roomCode,
        maxPlayers,
      });
    },
    [roomState]
  );

  const addBotToRoom = useCallback(
    (botDifficulty: BotDifficulty = "medium") => {
      if (!socketRef.current || !roomState) return;
      setErrorMessage(null);
      socketRef.current.emit("room:add-bot", {
        roomCode: roomState.roomCode,
        botDifficulty,
      });
    },
    [roomState]
  );

  const removeBotFromRoom = useCallback(
    (botPlayerId: string) => {
      if (!socketRef.current || !roomState) return;
      setErrorMessage(null);
      socketRef.current.emit("room:remove-bot", {
        roomCode: roomState.roomCode,
        botPlayerId,
      });
    },
    [roomState]
  );

  const joinRoom = useCallback((roomCode: string, playerName: string) => {
    if (!socketRef.current) return;
    clearSession();
    setErrorMessage(null);
    setRejectedEvent(null);
    socketRef.current.emit("room:join", {
      roomCode: roomCode.trim().toUpperCase(),
      playerName,
    });
  }, []);

  const startGame = useCallback(() => {
    if (!socketRef.current || !roomState) return;
    setErrorMessage(null);
    socketRef.current.emit("game:start", { roomCode: roomState.roomCode });
  }, [roomState]);

  const submitWord = useCallback(
    (word: string) => {
      if (!socketRef.current || !roomState) return;
      setRejectedEvent(null);
      socketRef.current.emit("word:submit", {
        roomCode: roomState.roomCode,
        word: word.trim(),
      });
    },
    [roomState]
  );

  const emitTyping = useCallback((isTyping: boolean, draft?: string) => {
    const roomCode = currentRoomCodeRef.current;
    if (!socketRef.current || !roomCode) return;
    socketRef.current.emit("typing:status", {
      roomCode,
      isTyping,
      draft: isTyping ? draft || "" : "",
    });
  }, []);

  const requestRematch = useCallback(() => {
    if (!socketRef.current || !roomState) return;
    setErrorMessage(null);
    setRejectedEvent(null);
    setLatestChatMessage(null);
    clearOpponentTyping();
    socketRef.current.emit("game:rematch", { roomCode: roomState.roomCode });
  }, [roomState, clearOpponentTyping]);

  const sendQuickChat = useCallback(
    (text: string) => {
      if (!socketRef.current || !roomState) return;
      const clean = text.trim();
      if (!clean) return;
      socketRef.current.emit("chat:send", {
        roomCode: roomState.roomCode,
        text: clean,
      });
    },
    [roomState]
  );

  const leaveRoom = useCallback(() => {
    if (socketRef.current && roomState?.roomCode) {
      socketRef.current.emit("match:quit", { roomCode: roomState.roomCode });
    }
    clearSession();
    currentPlayerIdRef.current = null;
    currentRoomCodeRef.current = null;
    lastRoomMetaRef.current = null;
    setRoomState(null);
    setCurrentPlayer(null);
    setLatestChatMessage(null);
    clearOpponentTyping();
    setErrorMessage(null);
    setRejectedEvent(null);
    setLastAcceptedWord(null);
  }, [clearOpponentTyping, roomState]);

  const offerDraw = useCallback(() => {
    if (!socketRef.current || !roomState) return;
    setErrorMessage(null);
    socketRef.current.emit("draw:offer", { roomCode: roomState.roomCode });
  }, [roomState]);

  const respondDraw = useCallback(
    (accept: boolean) => {
      if (!socketRef.current || !roomState) return;
      setErrorMessage(null);
      socketRef.current.emit("draw:respond", {
        roomCode: roomState.roomCode,
        accept,
      });
    },
    [roomState]
  );

  const quitMatch = useCallback(() => {
    leaveRoom();
  }, [leaveRoom]);

  const reportTabViolation = useCallback(() => {
    if (!socketRef.current || !roomState) return;
    socketRef.current.emit("player:tab-violation", { roomCode: roomState.roomCode });
  }, [roomState]);

  const sendInvite = useCallback(
    (targetUserId: string) => {
      if (!socketRef.current || !roomState) return;
      socketRef.current.emit("invite:send", {
        targetUserId,
        roomCode: roomState.roomCode,
      });
    },
    [roomState]
  );

  const dismissInvite = useCallback(() => {
    setIncomingInvite(null);
  }, []);

  const reconnectSocket = useCallback(() => {
    const s = socketRef.current;
    if (!s) return;
    s.disconnect();
    s.connect();
  }, []);

  const clearRejectedReason = useCallback(() => {
    setRejectedEvent(null);
  }, []);

  return {
    isConnected,
    roomState,
    currentPlayer,
    errorMessage,
    rejectedReason: rejectedEvent?.reason ?? null,
    rejectedId: rejectedEvent?.id ?? null,
    lastAcceptedWord,
    latestChatMessage,
    incomingInvite,
    typingDrafts,
    createRoom,
    createBotRoom,
    updateMatchDuration,
    updateMaxPlayers,
    addBotToRoom,
    removeBotFromRoom,
    joinRoom,
    startGame,
    submitWord,
    emitTyping,
    sendQuickChat,
    requestRematch,
    offerDraw,
    respondDraw,
    quitMatch,
    reportTabViolation,
    sendInvite,
    dismissInvite,
    reconnectSocket,
    leaveRoom,
    clearRejectedReason,
  };
}

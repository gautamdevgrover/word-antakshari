"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import type {
  BotDifficulty,
  ChatMessage,
  LiveMatchSummary,
  MatchDurationSeconds,
  MaxPlayersOption,
  Player,
  RoomInvitePayload,
  RoomState,
  SpectatorCheerEvent,
  SpectatorSummary,
} from "../types/game";

const SESSION_KEY = "word_antakshari_session";
const SPECTATE_KEY = "word_antakshari_spectate";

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

function saveSpectateSession(roomCode: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(SPECTATE_KEY, roomCode.trim().toUpperCase());
  } catch {
    // Ignore storage errors
  }
}

function readSpectateSession(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return sessionStorage.getItem(SPECTATE_KEY);
  } catch {
    return null;
  }
}

function clearSpectateSession(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(SPECTATE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface VoiceSignalPayload {
  type: "offer" | "answer" | "candidate";
  sdp?: string;
  candidate?: RTCIceCandidateInit;
}

export function useGameSocket(
  enabled: boolean,
  onMatchEnded?: () => void,
  socketToken?: string | null
) {
  const socketRef = useRef<Socket | null>(null);
  const currentPlayerIdRef = useRef<string | null>(null);
  const currentRoomCodeRef = useRef<string | null>(null);
  const lastRoomMetaRef = useRef<{ turnId: string | null; status: string } | null>(null);
  const onMatchEndedRef = useRef(onMatchEnded);
  onMatchEndedRef.current = onMatchEnded;
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const autoRestoringSpectateRef = useRef(false);
  const voiceSignalHandlerRef = useRef<
    ((fromPlayerId: string, signal: VoiceSignalPayload) => void) | null
  >(null);
  const voiceAudioHandlerRef = useRef<
    ((fromPlayerId: string, pcm: ArrayBuffer | Uint8Array) => void) | null
  >(null);

  const [isConnected, setIsConnected] = useState(false);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null);
  const [isSpectating, setIsSpectating] = useState(false);
  const [liveMatches, setLiveMatches] = useState<LiveMatchSummary[]>([]);
  const [quickMatchSearching, setQuickMatchSearching] = useState(false);
  const [quickMatchQueuedAt, setQuickMatchQueuedAt] = useState<number | null>(null);
  const [quickMatchWaitingCount, setQuickMatchWaitingCount] = useState(0);
  const [onlinePlayers, setOnlinePlayers] = useState(1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestChatMessage, setLatestChatMessage] = useState<ChatMessage | null>(null);
  const [latestSpectatorCheer, setLatestSpectatorCheer] = useState<SpectatorCheerEvent | null>(null);
  const [incomingInvite, setIncomingInvite] = useState<RoomInvitePayload | null>(null);
  const [typingDrafts, setTypingDrafts] = useState<Record<string, string>>({});
  const [peerMicStates, setPeerMicStates] = useState<Record<string, boolean>>({});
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
      setIsSpectating(false);
      setLiveMatches([]);
      setQuickMatchSearching(false);
      setQuickMatchQueuedAt(null);
      setQuickMatchWaitingCount(0);
      setIncomingInvite(null);
      setLatestChatMessage(null);
      clearOpponentTyping();
      clearSession();
      clearSpectateSession();
      currentPlayerIdRef.current = null;
      return;
    }

    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL?.trim() || undefined;
    const socket = io(socketUrl, {
      withCredentials: true,
      ...(socketToken ? { auth: { token: socketToken } } : {}),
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

      // Auto-restore saved player session or ?spectate= room on page refresh
      const params = new URLSearchParams(window.location.search);
      const spectateParam = params.get("spectate")?.trim().toUpperCase();
      if (spectateParam) {
        clearSession();
        socket.emit("room:spectate", { roomCode: spectateParam });
        return;
      }

      const saved = readSession();
      if (saved) {
        const urlRoom = params.get("room")?.trim().toUpperCase();
        if (urlRoom && urlRoom !== saved.roomCode.toUpperCase()) {
          clearSession();
        } else {
          socket.emit("room:rejoin", {
            roomCode: saved.roomCode,
            playerId: saved.playerId,
            reconnectToken: saved.reconnectToken,
          });
          return;
        }
      }

      const savedSpectate = readSpectateSession();
      if (savedSpectate) {
        autoRestoringSpectateRef.current = true;
        socket.emit("room:spectate", { roomCode: savedSpectate });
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
        autoRestoringSpectateRef.current = false;
        clearSpectateSession();
        setIsSpectating(false);
        setQuickMatchSearching(false);
        setQuickMatchQueuedAt(null);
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
        autoRestoringSpectateRef.current = false;
        clearSpectateSession();
        setIsSpectating(false);
        setQuickMatchSearching(false);
        setQuickMatchQueuedAt(null);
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
      setIsSpectating(false);
    });

    socket.on("room:spectating", ({ room }: { room: RoomState }) => {
      autoRestoringSpectateRef.current = false;
      clearSession();
      saveSpectateSession(room.roomCode);
      currentPlayerIdRef.current = null;
      currentRoomCodeRef.current = room.roomCode;
      lastRoomMetaRef.current = {
        turnId: room.currentTurnPlayerId,
        status: room.status,
      };
      setIsSpectating(true);
      setQuickMatchSearching(false);
      setQuickMatchQueuedAt(null);
      setCurrentPlayer(null);
      setRoomState(room);
      setIncomingInvite(null);
      setLatestChatMessage(null);
      clearOpponentTyping();
      setErrorMessage(null);
      setRejectedEvent(null);
    });

    socket.on(
      "room:spectators",
      ({
        roomCode,
        spectatorCount,
        spectators,
      }: {
        roomCode: string;
        spectatorCount: number;
        spectators?: SpectatorSummary[];
      }) => {
        setRoomState((prev) =>
          prev && prev.roomCode === roomCode
            ? {
                ...prev,
                spectatorCount,
                ...(Array.isArray(spectators) ? { spectators } : {}),
              }
            : prev
        );
      }
    );

    socket.on("spectator:cheered", (event: SpectatorCheerEvent) => {
      setLatestSpectatorCheer(event);
    });

    socket.on("rooms:live", ({ matches }: { matches: LiveMatchSummary[] }) => {
      setLiveMatches(Array.isArray(matches) ? matches : []);
    });

    socket.on("quickmatch:queued", ({ queuedAt }: { queuedAt?: number }) => {
      setQuickMatchSearching(true);
      setQuickMatchQueuedAt(typeof queuedAt === "number" ? queuedAt : Date.now());
    });

    socket.on("quickmatch:cancelled", () => {
      setQuickMatchSearching(false);
      setQuickMatchQueuedAt(null);
    });

    socket.on("quickmatch:queue-count", ({ count }: { count: number }) => {
      setQuickMatchWaitingCount(typeof count === "number" ? Math.max(0, count) : 0);
    });

    socket.on("lobby:stats", ({ onlinePlayers: online }: { onlinePlayers: number }) => {
      if (typeof online === "number") {
        setOnlinePlayers(Math.max(1, online));
      }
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

    socket.on("voice:state", ({ playerId, isMicOn }: { playerId: string; isMicOn: boolean }) => {
      setPeerMicStates((prev) => ({
        ...prev,
        [playerId]: Boolean(isMicOn),
      }));
    });

    socket.on(
      "voice:signal",
      ({ fromPlayerId, signal }: { fromPlayerId: string; signal: VoiceSignalPayload }) => {
        voiceSignalHandlerRef.current?.(fromPlayerId, signal);
      }
    );

    socket.on(
      "voice:audio",
      ({ fromPlayerId, pcm }: { fromPlayerId: string; pcm: ArrayBuffer | Uint8Array }) => {
        voiceAudioHandlerRef.current?.(fromPlayerId, pcm);
      }
    );

    socket.on("game:error", ({ message }: { message: string }) => {
      if (autoRestoringSpectateRef.current) {
        autoRestoringSpectateRef.current = false;
        clearSpectateSession();
        return;
      }
      setErrorMessage(message);
    });

    return () => {
      clearOpponentTyping();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, socketToken, clearOpponentTyping]);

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
    clearSpectateSession();
    setErrorMessage(null);
    setRejectedEvent(null);
    socketRef.current.emit("room:join", {
      roomCode: roomCode.trim().toUpperCase(),
      playerName,
    });
  }, []);

  const spectateRoom = useCallback((roomCode: string) => {
    if (!socketRef.current) return;
    const clean = roomCode.trim().toUpperCase();
    if (!clean) return;
    autoRestoringSpectateRef.current = false;
    setQuickMatchSearching(false);
    setQuickMatchQueuedAt(null);
    setErrorMessage(null);
    setRejectedEvent(null);
    socketRef.current.emit("room:spectate", { roomCode: clean });
  }, []);

  const joinQuickMatch = useCallback((playerName: string) => {
    if (!socketRef.current) return;
    clearSession();
    clearSpectateSession();
    setErrorMessage(null);
    setRejectedEvent(null);
    socketRef.current.emit("quickmatch:join", { playerName });
  }, []);

  const cancelQuickMatch = useCallback(() => {
    setQuickMatchSearching(false);
    setQuickMatchQueuedAt(null);
    if (!socketRef.current) return;
    socketRef.current.emit("quickmatch:cancel");
  }, []);

  const leaveSpectate = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit("room:leave-spectate");
    }
    autoRestoringSpectateRef.current = false;
    clearSpectateSession();
    currentPlayerIdRef.current = null;
    currentRoomCodeRef.current = null;
    lastRoomMetaRef.current = null;
    setIsSpectating(false);
    setRoomState(null);
    setCurrentPlayer(null);
    setLatestChatMessage(null);
    clearOpponentTyping();
    setPeerMicStates({});
    setErrorMessage(null);
    setRejectedEvent(null);
    setLastAcceptedWord(null);
  }, [clearOpponentTyping]);

  const refreshLiveMatches = useCallback(async () => {
    try {
      const res = await fetch("/api/rooms/live", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { matches?: LiveMatchSummary[] };
      setLiveMatches(Array.isArray(data.matches) ? data.matches : []);
    } catch {
      // Ignore transient network failures
    }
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

  const sendSpectatorCheer = useCallback(
    (emoji: string) => {
      if (!socketRef.current || !roomState) return;
      socketRef.current.emit("spectator:cheer", {
        roomCode: roomState.roomCode,
        emoji,
      });
    },
    [roomState]
  );

  const leaveRoom = useCallback(() => {
    if (isSpectating) {
      leaveSpectate();
      return;
    }
    if (socketRef.current && roomState?.roomCode) {
      socketRef.current.emit("match:quit", { roomCode: roomState.roomCode });
    }
    clearSession();
    clearSpectateSession();
    currentPlayerIdRef.current = null;
    currentRoomCodeRef.current = null;
    lastRoomMetaRef.current = null;
    setIsSpectating(false);
    setRoomState(null);
    setCurrentPlayer(null);
    setLatestChatMessage(null);
    clearOpponentTyping();
    setPeerMicStates({});
    setErrorMessage(null);
    setRejectedEvent(null);
    setLastAcceptedWord(null);
  }, [clearOpponentTyping, isSpectating, leaveSpectate, roomState]);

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

  const sendVoiceState = useCallback(
    (isMicOn: boolean) => {
      if (!socketRef.current || !roomState) return;
      socketRef.current.emit("voice:state", {
        roomCode: roomState.roomCode,
        isMicOn,
      });
    },
    [roomState]
  );

  const sendVoiceSignal = useCallback(
    (targetPlayerId: string, signal: VoiceSignalPayload) => {
      if (!socketRef.current || !roomState) return;
      socketRef.current.emit("voice:signal", {
        roomCode: roomState.roomCode,
        targetPlayerId,
        signal,
      });
    },
    [roomState]
  );

  const setVoiceSignalHandler = useCallback(
    (handler: ((fromPlayerId: string, signal: VoiceSignalPayload) => void) | null) => {
      voiceSignalHandlerRef.current = handler;
    },
    []
  );

  const sendVoiceAudio = useCallback(
    (pcm: ArrayBuffer) => {
      if (!socketRef.current || !roomState) return;
      socketRef.current.emit("voice:audio", {
        roomCode: roomState.roomCode,
        pcm,
      });
    },
    [roomState]
  );

  const setVoiceAudioHandler = useCallback(
    (handler: ((fromPlayerId: string, pcm: ArrayBuffer | Uint8Array) => void) | null) => {
      voiceAudioHandlerRef.current = handler;
    },
    []
  );

  return {
    isConnected,
    roomState,
    currentPlayer,
    isSpectating,
    liveMatches,
    quickMatchSearching,
    quickMatchQueuedAt,
    quickMatchWaitingCount,
    onlinePlayers,
    errorMessage,
    rejectedReason: rejectedEvent?.reason ?? null,
    rejectedId: rejectedEvent?.id ?? null,
    lastAcceptedWord,
    latestChatMessage,
    latestSpectatorCheer,
    incomingInvite,
    typingDrafts,
    peerMicStates,
    createRoom,
    createBotRoom,
    updateMatchDuration,
    updateMaxPlayers,
    addBotToRoom,
    removeBotFromRoom,
    joinRoom,
    spectateRoom,
    joinQuickMatch,
    cancelQuickMatch,
    leaveSpectate,
    refreshLiveMatches,
    startGame,
    submitWord,
    emitTyping,
    sendQuickChat,
    sendSpectatorCheer,
    requestRematch,
    offerDraw,
    respondDraw,
    quitMatch,
    sendInvite,
    dismissInvite,
    reconnectSocket,
    leaveRoom,
    clearRejectedReason,
    sendVoiceState,
    sendVoiceSignal,
    setVoiceSignalHandler,
    sendVoiceAudio,
    setVoiceAudioHandler,
  };
}

"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  isSoundMuted,
  setSoundMuted,
  unlockAudio,
  playMatchStart,
  playWordAccepted,
  playWordRejected,
  playTick,
  playTurnTimeout,
  playChatPop,
} from "../lib/sound";
import type { ChatMessage, Player, RoomState } from "../types/game";

const QUICK_CHAT_OPTIONS = [
  "🔥 Nice!",
  "😂 Haha",
  "👏 Well played!",
  "🤯 Crazy word!",
  "😅 Tough letter!",
  "⏰ Hurry up!",
  "🤔 Thinking...",
  "😎 Too easy!",
  "🫣 Oops!",
  "🙌 Let's go!",
  "💀 Nooo!",
  "🔥",
  "😂",
  "👏",
  "❤️",
  "🤯",
];

function isPureEmoji(text: string): boolean {
  return /^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D\s]+$/u.test(text);
}

interface WordMeaningResult {
  found: boolean;
  word: string;
  phonetic?: string;
  partOfSpeech?: string;
  definition?: string;
  example?: string;
}

interface ArenaProps {
  roomState: RoomState;
  currentPlayer: Player;
  isConnected: boolean;
  rejectedReason: string | null;
  rejectedId: number | null;
  lastAcceptedWord: {
    word: string;
    score: number;
    nextLetter: string;
    playerId: string;
    playerName: string;
    id: number;
  } | null;
  latestChatMessage: ChatMessage | null;
  isOpponentTyping: boolean;
  onSubmitWord: (word: string) => void;
  onTypingChange: (isTyping: boolean) => void;
  onSendQuickChat: (text: string) => void;
  onOfferDraw: () => void;
  onRespondDraw: (accept: boolean) => void;
  onQuitMatch: () => void;
  onClearRejectedReason: () => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function Arena({
  roomState,
  currentPlayer,
  isConnected,
  rejectedReason,
  rejectedId,
  lastAcceptedWord,
  latestChatMessage,
  isOpponentTyping,
  onSubmitWord,
  onTypingChange,
  onSendQuickChat,
  onOfferDraw,
  onRespondDraw,
  onQuitMatch,
  onClearRejectedReason,
}: ArenaProps) {
  const [wordInput, setWordInput] = useState("");
  const [caretPos, setCaretPos] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [turnTimeLeft, setTurnTimeLeft] = useState<number>(roomState.turnDurationSeconds);
  const [matchTimeLeft, setMatchTimeLeft] = useState<number>(roomState.matchDurationSeconds);
  const [eventBanner, setEventBanner] = useState<string | null>(null);
  const [myReaction, setMyReaction] = useState<ChatMessage | null>(null);
  const [oppReaction, setOppReaction] = useState<ChatMessage | null>(null);
  const [peekWord, setPeekWord] = useState<string | null>(null);
  const [peekLoading, setPeekLoading] = useState(false);
  const [peekData, setPeekData] = useState<WordMeaningResult | null>(null);
  const [showMatchMenu, setShowMatchMenu] = useState(false);
  const [confirmQuitOpen, setConfirmQuitOpen] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const chatContainerRef = useRef<HTMLElement>(null);
  const visibleTextRef = useRef<HTMLDivElement>(null);
  const meaningCacheRef = useRef<Map<string, WordMeaningResult>>(new Map());
  const prevChainLenRef = useRef(roomState.wordChain.length);
  const prevStatusRef = useRef<string | null>(null);
  const lastAcceptedIdRef = useRef<number | null>(null);
  const lastRejectedIdRef = useRef<number | null>(null);
  const lastChatIdRef = useRef<string | null>(null);
  const lastChatSentAtRef = useRef<number>(0);
  const myReactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const oppReactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingEmitAtRef = useRef<number>(0);
  const isCurrentlyTypingRef = useRef<boolean>(false);
  const lastEventTsRef = useRef<number | null>(null);
  const lastTickTurnSecRef = useRef<number | null>(null);
  const lastTickMatchSecRef = useRef<number | null>(null);

  const isMyTurn = roomState.currentTurnPlayerId === currentPlayer.id;
  const opponent = roomState.players.find((p) => p.id !== currentPlayer.id);

  // Sync mute state on mount
  useEffect(() => {
    setMuted(isSoundMuted());
  }, []);

  const toggleMute = () => {
    unlockAudio();
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const scrollChatToBottom = useCallback((smooth: boolean) => {
    const el = chatContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  const stopTypingSignal = useCallback(() => {
    if (typingIdleTimerRef.current) {
      clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (isCurrentlyTypingRef.current) {
      isCurrentlyTypingRef.current = false;
      onTypingChange(false);
    }
  }, [onTypingChange]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (myReactionTimerRef.current) clearTimeout(myReactionTimerRef.current);
      if (oppReactionTimerRef.current) clearTimeout(oppReactionTimerRef.current);
      if (typingIdleTimerRef.current) clearTimeout(typingIdleTimerRef.current);
    };
  }, []);

  // Lock Arena height to mobile visualViewport
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const syncViewport = () => {
      setViewportHeight(vv.height);
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      requestAnimationFrame(() => scrollChatToBottom(false));
    };

    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
    return () => {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
    };
  }, [scrollChatToBottom]);

  // Play match start chime when entering active status (including rematch)
  useEffect(() => {
    if (roomState.status === "active" && prevStatusRef.current !== "active") {
      playMatchStart();
      setWordInput("");
      setCaretPos(0);
      setEventBanner(null);
      setMyReaction(null);
      setOppReaction(null);
      setShowMatchMenu(false);
      setConfirmQuitOpen(false);
      lastTickTurnSecRef.current = null;
      lastTickMatchSecRef.current = null;
    }
    if (roomState.status !== "active") {
      stopTypingSignal();
      setShowMatchMenu(false);
      setConfirmQuitOpen(false);
    }
    prevStatusRef.current = roomState.status;
  }, [roomState.status, stopTypingSignal]);

  // Clear input as soon as a word is accepted, without touching keyboard focus
  useEffect(() => {
    if (roomState.wordChain.length > prevChainLenRef.current) {
      setWordInput("");
      setCaretPos(0);
      onClearRejectedReason();
      stopTypingSignal();
      lastTickTurnSecRef.current = null;
    }
    prevChainLenRef.current = roomState.wordChain.length;
  }, [roomState.wordChain.length, onClearRejectedReason, stopTypingSignal]);

  // Sound on word accepted
  useEffect(() => {
    if (!lastAcceptedWord || lastAcceptedWord.id === lastAcceptedIdRef.current) return;
    lastAcceptedIdRef.current = lastAcceptedWord.id;
    playWordAccepted(lastAcceptedWord.playerId === currentPlayer.id);
  }, [lastAcceptedWord, currentPlayer.id]);

  // Sound + vibrate on word rejected
  useEffect(() => {
    if (!rejectedId || rejectedId === lastRejectedIdRef.current) return;
    lastRejectedIdRef.current = rejectedId;
    playWordRejected();
  }, [rejectedId]);

  // Show quick chat/emoji reaction under sender's profile for 3 seconds (not inside word chain)
  useEffect(() => {
    if (!latestChatMessage || latestChatMessage.id === lastChatIdRef.current) return;
    lastChatIdRef.current = latestChatMessage.id;

    const isMine = latestChatMessage.playerId === currentPlayer.id;
    playChatPop(isMine);

    if (isMine) {
      if (myReactionTimerRef.current) clearTimeout(myReactionTimerRef.current);
      setMyReaction(latestChatMessage);
      myReactionTimerRef.current = setTimeout(() => {
        setMyReaction(null);
        myReactionTimerRef.current = null;
      }, 3000);
    } else {
      if (oppReactionTimerRef.current) clearTimeout(oppReactionTimerRef.current);
      setOppReaction(latestChatMessage);
      oppReactionTimerRef.current = setTimeout(() => {
        setOppReaction(null);
        oppReactionTimerRef.current = null;
      }, 3000);
    }
  }, [latestChatMessage, currentPlayer.id]);

  // Sound + banner on server turn timeout or draw declined event
  useEffect(() => {
    const ev = roomState.lastEvent;
    if (!ev || ev.timestamp === lastEventTsRef.current) return;
    lastEventTsRef.current = ev.timestamp;

    if (ev.type === "turn_timeout" || ev.type === "draw_declined") {
      if (ev.type === "turn_timeout") {
        playTurnTimeout();
        stopTypingSignal();
      }
      setEventBanner(ev.message);
      const timer = setTimeout(() => setEventBanner(null), 3500);
      return () => clearTimeout(timer);
    }
  }, [roomState.lastEvent, stopTypingSignal]);

  // Scroll word chain smoothly when words arrive or opponent starts typing
  useEffect(() => {
    scrollChatToBottom(true);
  }, [roomState.wordChain.length, isOpponentTyping, scrollChatToBottom]);

  // Keep visible text scrolled so caret remains visible on long words
  useEffect(() => {
    const el = visibleTextRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [wordInput, caretPos]);

  // Real-time Turn Countdown + Tick sound on last 5 seconds of your turn
  useEffect(() => {
    if (roomState.status !== "active" || !roomState.turnExpiresAt) {
      setTurnTimeLeft(0);
      return;
    }

    const updateTurn = () => {
      const remainingMs = roomState.turnExpiresAt! - Date.now();
      const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
      setTurnTimeLeft(seconds);

      if (
        isMyTurn &&
        seconds >= 1 &&
        seconds <= 5 &&
        lastTickTurnSecRef.current !== seconds
      ) {
        lastTickTurnSecRef.current = seconds;
        playTick(seconds <= 3);
      }
    };

    updateTurn();
    const interval = setInterval(updateTurn, 100);
    return () => clearInterval(interval);
  }, [roomState.status, roomState.turnExpiresAt, isMyTurn]);

  // Real-time Match Countdown + Tick sound on final 5 seconds of the match
  useEffect(() => {
    if (roomState.status !== "active" || !roomState.matchEndsAt) {
      setMatchTimeLeft(roomState.status === "game_over" ? 0 : roomState.matchDurationSeconds);
      return;
    }

    const updateMatch = () => {
      const remainingMs = roomState.matchEndsAt! - Date.now();
      const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
      setMatchTimeLeft(seconds);

      if (
        seconds >= 1 &&
        seconds <= 5 &&
        lastTickMatchSecRef.current !== seconds
      ) {
        lastTickMatchSecRef.current = seconds;
        playTick(true);
      }
    };

    updateMatch();
    const interval = setInterval(updateMatch, 200);
    return () => clearInterval(interval);
  }, [roomState.status, roomState.matchEndsAt, roomState.matchDurationSeconds]);

  const submitCurrentWord = useCallback(() => {
    unlockAudio();
    if (!isMyTurn || !wordInput.trim() || roomState.status !== "active") return;
    stopTypingSignal();
    onSubmitWord(wordInput.trim());
  }, [isMyTurn, wordInput, roomState.status, stopTypingSignal, onSubmitWord]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    unlockAudio();
    if (!isMyTurn || roomState.status !== "active") {
      return;
    }
    const raw = e.target.value;
    const rawCaret = e.target.selectionStart ?? raw.length;
    const sanitizedBeforeCaret = raw.slice(0, rawCaret).replace(/[^a-zA-Z]/g, "");
    const sanitized = raw.replace(/[^a-zA-Z]/g, "").toLowerCase();

    setWordInput(sanitized);
    setCaretPos(Math.min(sanitized.length, sanitizedBeforeCaret.length));
    if (rejectedReason) onClearRejectedReason();

    if (sanitized.length > 0) {
      const now = Date.now();
      if (!isCurrentlyTypingRef.current || now - lastTypingEmitAtRef.current > 1500) {
        isCurrentlyTypingRef.current = true;
        lastTypingEmitAtRef.current = now;
        onTypingChange(true);
      }
      if (typingIdleTimerRef.current) clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = setTimeout(() => {
        isCurrentlyTypingRef.current = false;
        onTypingChange(false);
        typingIdleTimerRef.current = null;
      }, 2000);
    } else {
      stopTypingSignal();
    }
  };

  const handleQuickChatClick = useCallback(
    (text: string) => {
      unlockAudio();
      const now = Date.now();
      if (now - lastChatSentAtRef.current < 500) return;
      lastChatSentAtRef.current = now;
      onSendQuickChat(text);
    },
    [onSendQuickChat]
  );

  const handlePeekWord = useCallback(async (rawWord: string) => {
    const word = rawWord.trim().toLowerCase();
    setPeekWord(word);

    const cached = meaningCacheRef.current.get(word);
    if (cached) {
      setPeekData(cached);
      setPeekLoading(false);
      return;
    }

    setPeekData(null);
    setPeekLoading(true);
    try {
      const res = await fetch(`/api/word/${encodeURIComponent(word)}`, {
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) {
        setPeekData({ found: false, word });
      } else {
        const data = (await res.json()) as WordMeaningResult;
        if (data.found) {
          meaningCacheRef.current.set(word, data);
        }
        setPeekData(data);
      }
    } catch {
      setPeekData({ found: false, word });
    } finally {
      setPeekLoading(false);
    }
  }, []);

  const syncCaretFromInput = (el: HTMLInputElement) => {
    const pos = el.selectionStart ?? wordInput.length;
    setCaretPos(Math.min(wordInput.length, pos));
  };

  const maxTurnTime = roomState.turnDurationSeconds || 30;
  const turnPercent = Math.min(100, Math.max(0, (turnTimeLeft / maxTurnTime) * 100));

  const requiredLetter = roomState.requiredLetter
    ? roomState.requiredLetter.toUpperCase()
    : roomState.lastWord
    ? roomState.lastWord[roomState.lastWord.length - 1]?.toUpperCase() || ""
    : "";

  const inputPlaceholder =
    roomState.status !== "active"
      ? "Match finished!"
      : isMyTurn
      ? requiredLetter
        ? `Your turn! Start with ${requiredLetter}`
        : "Your turn! Type any word..."
      : `Waiting for ${opponent?.name || "Opponent"}...`;

  const showOpponentTyping =
    roomState.status === "active" && !isMyTurn && isOpponentTyping;

  const drawOfferedByMe =
    roomState.status === "active" && roomState.drawOfferBy === currentPlayer.id;
  const drawOfferedByOpponent =
    roomState.status === "active" &&
    Boolean(roomState.drawOfferBy) &&
    roomState.drawOfferBy !== currentPlayer.id;

  return (
    <div
      onPointerDown={() => unlockAudio()}
      className="fixed inset-x-0 top-0 flex w-full flex-col bg-neutral-950 select-none overflow-hidden"
      style={{ height: viewportHeight ? `${viewportHeight}px` : "100dvh" }}
    >
      {/* 1. TOP HEADER + 2-PLAYER PROFILE BAR (with 3-second reaction popovers below profiles) */}
      <div className="relative z-30 shrink-0 bg-black text-white shadow-md">
        {/* Row 1: Turn Ring | Match Clock | Mute & Word Count */}
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
          {/* Left: Circular 30s Turn Timer */}
          <div className="flex items-center gap-2">
            <div className="relative flex h-9 w-9 items-center justify-center">
              <svg className="h-9 w-9 -rotate-90 transform" viewBox="0 0 36 36">
                <path
                  className="text-neutral-800"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className={`transition-all duration-200 ease-linear ${
                    turnTimeLeft <= 5
                      ? "text-rose-500 animate-pulse"
                      : turnTimeLeft <= 10
                      ? "text-amber-400"
                      : isMyTurn
                      ? "text-sky-400"
                      : "text-emerald-400"
                  }`}
                  strokeDasharray={`${Math.round(turnPercent)}, 100`}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>
              <span
                className={`absolute font-mono text-[11px] font-black ${
                  turnTimeLeft <= 5
                    ? "text-rose-400"
                    : turnTimeLeft <= 10
                    ? "text-amber-300"
                    : "text-white"
                }`}
              >
                {turnTimeLeft}s
              </span>
            </div>
            <span className="text-[11px] font-bold text-neutral-400">
              {roomState.wordChain.length}{" "}
              {roomState.wordChain.length === 1 ? "word" : "words"}
            </span>
          </div>

          {/* Center: Match Clock */}
          <div
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-sm font-black ${
              matchTimeLeft <= 10
                ? "border-rose-500/60 bg-rose-500/20 text-rose-300 animate-pulse"
                : matchTimeLeft <= 30
                ? "border-amber-400/50 bg-amber-400/15 text-amber-300"
                : "border-white/15 bg-neutral-900 text-amber-300"
            }`}
          >
            <span className="text-xs">⏱</span>
            <span>{formatClock(matchTimeLeft)}</span>
          </div>

          {/* Right: Sound Mute Toggle + Match Options Menu (Draw / Exit) */}
          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={toggleMute}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-neutral-900 text-sm text-neutral-200 transition active:scale-90 hover:bg-neutral-800"
            >
              {muted ? "🔇" : "🔊"}
            </button>

            {roomState.status === "active" && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setShowMatchMenu((v) => !v)}
                aria-label="Match options"
                className="relative flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-neutral-900 text-base font-black text-neutral-200 transition active:scale-90 hover:bg-neutral-800"
              >
                ⋯
                {drawOfferedByMe && (
                  <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-black" />
                )}
              </button>
            )}

            {showMatchMenu && roomState.status === "active" && (
              <div
                onPointerDown={(e) => e.preventDefault()}
                className="absolute right-0 top-full mt-2 z-50 w-44 rounded-2xl border border-white/15 bg-neutral-900 p-1.5 shadow-2xl animate-pop-in"
              >
                <button
                  type="button"
                  disabled={drawOfferedByMe || drawOfferedByOpponent}
                  onClick={() => {
                    onOfferDraw();
                    setShowMatchMenu(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-amber-300 transition hover:bg-white/10 disabled:opacity-45"
                >
                  <span>🤝</span>
                  <span>{drawOfferedByMe ? "Draw Offered..." : "Offer Draw"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMatchMenu(false);
                    setConfirmQuitOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-rose-400 transition hover:bg-rose-500/15"
                >
                  <span>🚪</span>
                  <span>Exit Match</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Player Profiles (Left = Opponent, Right = You) + Active Turn Clarity */}
        <div className="relative grid grid-cols-2 gap-2 bg-neutral-950 px-2.5 py-2 border-b border-white/10">
          {/* LEFT PROFILE: Opponent */}
          <div
            className={`flex items-center justify-between gap-1.5 rounded-xl border px-2 py-1.5 min-w-0 transition-all ${
              !isMyTurn && roomState.status === "active"
                ? "border-emerald-400 bg-emerald-500/15 shadow-[0_0_12px_rgba(16,185,129,0.25)]"
                : "border-white/10 bg-neutral-900/70 opacity-65"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-emerald-400 bg-emerald-950 text-emerald-300">
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white leading-tight">
                  {opponent?.name || "Opponent"}
                </p>
                {opponent && !opponent.connected ? (
                  <p className="text-[10px] font-bold text-amber-400 animate-pulse leading-tight">
                    Offline • reconnecting
                  </p>
                ) : roomState.status === "active" && !isMyTurn ? (
                  showOpponentTyping ? (
                    <p className="text-[10px] font-bold text-emerald-300 animate-pulse leading-tight">
                      typing...
                    </p>
                  ) : (
                    <p className="text-[10px] font-extrabold text-emerald-400 leading-tight">
                      ● TURN
                    </p>
                  )
                ) : (
                  <p className="text-[10px] font-medium text-neutral-500 leading-tight">
                    Waiting
                  </p>
                )}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <span className="font-mono text-sm font-black text-emerald-400">
                {opponent?.score || 0}
              </span>
              <span className="ml-0.5 text-[9px] text-neutral-400">pts</span>
            </div>
          </div>

          {/* RIGHT PROFILE: You */}
          <div
            className={`flex items-center justify-between gap-1.5 rounded-xl border px-2 py-1.5 min-w-0 transition-all ${
              isMyTurn && roomState.status === "active"
                ? "border-sky-400 bg-sky-500/20 shadow-[0_0_12px_rgba(56,189,248,0.3)]"
                : "border-white/10 bg-neutral-900/70 opacity-65"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-sky-400 bg-sky-950 text-sky-300">
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white leading-tight">
                  {currentPlayer.name} (You)
                </p>
                {roomState.status === "active" && isMyTurn ? (
                  <p className="text-[10px] font-extrabold text-sky-300 animate-pulse leading-tight">
                    ● YOUR TURN
                  </p>
                ) : (
                  <p className="text-[10px] font-medium text-neutral-500 leading-tight">
                    Waiting
                  </p>
                )}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <span className="font-mono text-sm font-black text-sky-400">
                {currentPlayer.score}
              </span>
              <span className="ml-0.5 text-[9px] text-neutral-400">pts</span>
            </div>
          </div>

          {/* 3-Second Floating Quick Chat / Emoji Popovers Below Sender's Profile */}
          {oppReaction && (
            <div
              key={`opp-react-${oppReaction.id}`}
              className="pointer-events-none absolute left-3 top-full mt-2 z-40 max-w-[70%] animate-pop-in"
            >
              <div className="relative inline-flex items-center gap-1.5 rounded-2xl border border-emerald-400 bg-emerald-950/95 px-3 py-1.5 text-xs font-bold text-white shadow-xl">
                <span className="absolute -top-1.5 left-4 h-0 w-0 border-x-[6px] border-x-transparent border-b-[6px] border-b-emerald-400" />
                <span className={isPureEmoji(oppReaction.text) ? "text-xl leading-none" : ""}>
                  {oppReaction.text}
                </span>
              </div>
            </div>
          )}

          {myReaction && (
            <div
              key={`my-react-${myReaction.id}`}
              className="pointer-events-none absolute right-3 top-full mt-2 z-40 max-w-[70%] animate-pop-in"
            >
              <div className="relative inline-flex items-center gap-1.5 rounded-2xl border border-sky-400 bg-sky-950/95 px-3 py-1.5 text-xs font-bold text-white shadow-xl">
                <span className="absolute -top-1.5 right-4 h-0 w-0 border-x-[6px] border-x-transparent border-b-[6px] border-b-sky-400" />
                <span className={isPureEmoji(myReaction.text) ? "text-xl leading-none" : ""}>
                  {myReaction.text}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Thin Linear Turn Progress Bar */}
        <div className="h-[3px] w-full bg-neutral-900">
          <div
            className={`h-full transition-all duration-150 ease-linear ${
              turnTimeLeft <= 5
                ? "bg-rose-500"
                : isMyTurn
                ? "bg-sky-400"
                : "bg-emerald-400"
            }`}
            style={{ width: `${turnPercent}%` }}
          />
        </div>
      </div>

      {/* 2. WORD CHAIN STREAM ONLY (Honeycomb background, no quick-chat clutter) */}
      <main
        ref={chatContainerRef}
        className="honeycomb-bg relative flex-1 overflow-y-auto overscroll-contain px-4 py-5 space-y-4"
      >
        {!isConnected && (
          <div className="sticky top-0 z-20 mx-auto max-w-xs rounded-full bg-rose-600 px-3.5 py-1.5 text-center text-xs font-bold text-white shadow-md animate-pulse">
            🔄 Connection lost — reconnecting...
          </div>
        )}

        {eventBanner && (
          <div className="sticky top-0 z-10 mx-auto max-w-xs rounded-full bg-amber-500 px-3.5 py-1.5 text-center text-xs font-bold text-black shadow-md">
            {eventBanner}
          </div>
        )}

        {drawOfferedByOpponent && (
          <div className="sticky top-2 z-20 mx-auto max-w-xs rounded-2xl border border-amber-400/50 bg-neutral-900/95 p-3 text-center text-white shadow-xl backdrop-blur-xs animate-pop-in">
            <p className="text-xs font-bold text-amber-300">
              🤝 {opponent?.name || "Opponent"} offered a Draw
            </p>
            <div className="mt-2.5 flex items-center justify-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => onRespondDraw(true)}
                className="flex-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-black transition active:scale-95 hover:bg-emerald-400"
              >
                Accept Draw
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => onRespondDraw(false)}
                className="flex-1 rounded-xl border border-white/15 bg-neutral-800 px-3 py-1.5 text-xs font-bold text-neutral-200 transition active:scale-95 hover:bg-neutral-700"
              >
                Decline
              </button>
            </div>
          </div>
        )}

        {drawOfferedByMe && (
          <div className="sticky top-2 z-10 mx-auto max-w-xs rounded-full border border-amber-400/40 bg-neutral-900/90 px-3.5 py-1 text-center text-[11px] font-bold text-amber-300 shadow-md">
            🤝 Draw offered — waiting for {opponent?.name || "Opponent"}...
          </div>
        )}

        {roomState.wordChain.length > 0 && (
          <div className="text-center">
            <span className="inline-block rounded-full bg-white/85 px-2.5 py-0.5 text-[10px] font-semibold text-neutral-500 border border-neutral-200/80 shadow-2xs">
              💡 Tap any word for its meaning
            </span>
          </div>
        )}

        {roomState.wordChain.length === 0 ? (
          <div className="my-auto flex flex-col items-center justify-center text-center py-12 opacity-85">
            <div className="rounded-2xl bg-white/90 px-4 py-3 shadow-xs border border-neutral-200">
              <p className="text-xs font-bold text-neutral-700 uppercase tracking-wider">
                {Math.round(roomState.matchDurationSeconds / 60)}-Minute Match Started!
              </p>
              <p className="mt-1 text-sm text-neutral-600">
                {isMyTurn
                  ? "It's your turn! Send any valid word to kick off the chain."
                  : `${opponent?.name || "Opponent"}'s turn to send the first word.`}
              </p>
            </div>
          </div>
        ) : (
          roomState.wordChain.map((entry, index) => {
            const isMe = entry.playerId === currentPlayer.id;

            if (isMe) {
              return (
                <div
                  key={`word-${index}-${entry.timestamp}`}
                  className="flex items-center justify-end gap-2.5"
                >
                  <div className="flex flex-col items-end max-w-[75%]">
                    <button
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void handlePeekWord(entry.word)}
                      className="relative rounded-2xl bg-[#0284c7] px-4 py-2.5 text-left text-base font-semibold text-white shadow-sm break-words max-w-full transition active:scale-95"
                    >
                      {entry.word}
                      <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-l-[8px] border-l-[#0284c7]" />
                    </button>
                    <span className="mt-0.5 text-[10px] font-bold text-neutral-500 mr-2">
                      +{entry.score} pts
                    </span>
                  </div>

                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-sky-500 bg-sky-100 shadow-xs">
                    <svg className="h-6 w-6 text-sky-700" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                    </svg>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={`word-${index}-${entry.timestamp}`}
                className="flex items-center justify-start gap-2.5"
              >
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-emerald-100 shadow-xs">
                  <svg className="h-6 w-6 text-emerald-700" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
                  </svg>
                </div>

                <div className="flex flex-col items-start max-w-[75%]">
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void handlePeekWord(entry.word)}
                    className="relative rounded-2xl bg-[#059669] px-4 py-2.5 text-left text-base font-semibold text-white shadow-sm break-words max-w-full transition active:scale-95"
                  >
                    {entry.word}
                    <span className="absolute -left-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-r-[8px] border-r-[#059669]" />
                  </button>
                  <span className="mt-0.5 text-[10px] font-bold text-neutral-500 ml-2">
                    +{entry.score} pts
                  </span>
                </div>
              </div>
            );
          })
        )}

        {/* WhatsApp-style Typing Bubble: ONLY shown while opponent is actively typing */}
        {showOpponentTyping && (
          <div className="flex items-center gap-2.5 pt-1 animate-pop-in">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-emerald-100 shadow-xs">
              <svg className="h-6 w-6 text-emerald-700" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
              </svg>
            </div>
            <div className="relative rounded-2xl bg-[#059669]/90 px-4 py-3 text-white shadow-sm">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce"></span>
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.2s]"></span>
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.4s]"></span>
              </span>
              <span className="absolute -left-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-r-[8px] border-r-[#059669]/90" />
            </div>
          </div>
        )}
      </main>

      {/* 3. BOTTOM QUICK CHAT + INPUT BAR */}
      <footer
        className={`relative bg-black px-3 pt-1.5 pb-2 sm:pb-3 shadow-2xl z-30 shrink-0 transition-colors ${
          isMyTurn && roomState.status === "active"
            ? "border-t-2 border-sky-500"
            : "border-t border-neutral-900"
        }`}
      >
        {rejectedReason && (
          <div className="absolute -top-11 left-4 right-4 rounded-xl bg-rose-600 px-3 py-2 text-center text-xs font-bold text-white shadow-lg animate-shake">
            ⚠️ {rejectedReason}
          </div>
        )}

        {/* Quick Chat & Emoji Strip (keeps mobile keyboard steady on tap) */}
        <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {QUICK_CHAT_OPTIONS.map((text) => (
            <button
              key={text}
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleQuickChatClick(text)}
              className="shrink-0 rounded-full border border-white/15 bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-200 transition active:scale-90 hover:bg-neutral-800"
            >
              {text}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {/* Starting Letter Badge */}
          <div
            className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg shadow-xs transition-colors ${
              isMyTurn && roomState.status === "active"
                ? "bg-[#0284c7] text-white ring-2 ring-sky-400/50"
                : "bg-neutral-900 text-neutral-500"
            }`}
          >
            <span className="font-serif text-2xl font-black tracking-tight">
              {requiredLetter || "★"}
            </span>
          </div>

          {/* Visible text layer + transparent password input overlay */}
          <div
            onClick={() => {
              unlockAudio();
              inputRef.current?.focus();
            }}
            className={`relative flex flex-1 items-center rounded-md px-3.5 py-2.5 shadow-inner min-h-[44px] cursor-text overflow-hidden transition-all ${
              isMyTurn && roomState.status === "active"
                ? "bg-white ring-2 ring-sky-400/70"
                : "bg-neutral-200/90"
            }`}
          >
            <div
              ref={visibleTextRef}
              className="pointer-events-none flex items-center w-full overflow-x-auto whitespace-nowrap text-base font-medium select-none"
            >
              {wordInput ? (
                <span className="text-neutral-950 flex items-center">
                  <span>{wordInput.slice(0, caretPos)}</span>
                  {isFocused && (
                    <span className="inline-block w-[2px] h-5 bg-[#0284c7] animate-pulse" />
                  )}
                  <span>{wordInput.slice(caretPos)}</span>
                </span>
              ) : (
                <span
                  className={`truncate flex items-center ${
                    isMyTurn && roomState.status === "active"
                      ? "text-neutral-500 font-semibold"
                      : "text-neutral-500"
                  }`}
                >
                  {isFocused && isMyTurn && (
                    <span className="inline-block w-[2px] h-5 bg-[#0284c7] mr-[1px] animate-pulse" />
                  )}
                  <span>{inputPlaceholder}</span>
                </span>
              )}
            </div>

            <input
              ref={inputRef}
              type="password"
              name="word_chain_entry"
              value={wordInput}
              onFocus={() => {
                unlockAudio();
                setIsFocused(true);
              }}
              onBlur={() => {
                setIsFocused(false);
                stopTypingSignal();
              }}
              onChange={handleInputChange}
              onSelect={(e) => syncCaretFromInput(e.currentTarget)}
              onKeyUp={(e) => syncCaretFromInput(e.currentTarget)}
              onClick={(e) => syncCaretFromInput(e.currentTarget)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitCurrentWord();
                }
              }}
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
              aria-label={inputPlaceholder}
              style={{ WebkitTextFillColor: "transparent" }}
              className="absolute inset-0 h-full w-full bg-transparent text-transparent caret-transparent text-base focus:outline-none cursor-text"
            />
          </div>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submitCurrentWord}
            disabled={!isMyTurn || !wordInput.trim() || roomState.status !== "active"}
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#0ea5e9] text-white shadow-md transition active:scale-90 disabled:opacity-40 hover:bg-[#0284c7]"
            aria-label="Send Word"
          >
            <svg
              className="h-5 w-5 transform translate-x-0.5 -rotate-45"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
            </svg>
          </button>
        </div>
      </footer>

      {/* 4. WORD MEANING PEEK MODAL */}
      {peekWord && (
        <div
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setPeekWord(null)}
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl border border-white/15 bg-neutral-900 p-4 text-left text-white shadow-2xl animate-pop-in"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-black uppercase tracking-wide text-sky-300">
                  {peekWord}
                </h3>
                {peekData?.phonetic && (
                  <p className="text-xs font-mono text-neutral-400">{peekData.phonetic}</p>
                )}
              </div>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setPeekWord(null)}
                aria-label="Close definition"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-neutral-300 hover:bg-white/20"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 text-xs leading-relaxed text-neutral-200">
              {peekLoading ? (
                <p className="text-neutral-400 animate-pulse">Looking up definition...</p>
              ) : peekData?.found ? (
                <div className="space-y-2">
                  {peekData.partOfSpeech && (
                    <span className="inline-block rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 uppercase">
                      {peekData.partOfSpeech}
                    </span>
                  )}
                  <p>{peekData.definition}</p>
                  {peekData.example && (
                    <p className="italic text-neutral-400 border-l-2 border-sky-500/50 pl-2">
                      “{peekData.example}”
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-neutral-400">
                  Definition not available in the quick dictionary, though this word is valid in the game!
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {/* 5. CONFIRM EXIT / QUIT MATCH MODAL */}
      {confirmQuitOpen && (
        <div
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setConfirmQuitOpen(false)}
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl border border-white/15 bg-neutral-900 p-4 text-center text-white shadow-2xl animate-pop-in"
          >
            <div className="text-3xl">🚪</div>
            <h3 className="mt-1.5 text-base font-black text-white">Exit Match?</h3>
            <p className="mt-1 text-xs text-neutral-400">
              Leaving now counts as a forfeit and awards the win to{" "}
              <span className="font-semibold text-emerald-400">
                {opponent?.name || "your opponent"}
              </span>
              .
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setConfirmQuitOpen(false)}
                className="flex-1 rounded-xl border border-white/15 bg-neutral-800 py-2.5 text-xs font-bold text-neutral-200 transition active:scale-95 hover:bg-neutral-700"
              >
                Keep Playing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmQuitOpen(false);
                  onQuitMatch();
                }}
                className="flex-1 rounded-xl bg-rose-600 py-2.5 text-xs font-black text-white transition active:scale-95 hover:bg-rose-500"
              >
                Exit Match
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

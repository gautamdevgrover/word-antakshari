"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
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
import type { ChatMessage, Player, RoomState, WordEntry } from "../types/game";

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

interface ArenaProps {
  roomState: RoomState;
  currentPlayer: Player;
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
  chatMessages: ChatMessage[];
  onSubmitWord: (word: string) => void;
  onSendQuickChat: (text: string) => void;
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
  rejectedReason,
  rejectedId,
  lastAcceptedWord,
  chatMessages,
  onSubmitWord,
  onSendQuickChat,
  onClearRejectedReason,
}: ArenaProps) {
  const [wordInput, setWordInput] = useState("");
  const [caretPos, setCaretPos] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [turnTimeLeft, setTurnTimeLeft] = useState<number>(roomState.turnDurationSeconds);
  const [matchTimeLeft, setMatchTimeLeft] = useState<number>(roomState.matchDurationSeconds);
  const [eventBanner, setEventBanner] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const chatContainerRef = useRef<HTMLElement>(null);
  const visibleTextRef = useRef<HTMLDivElement>(null);
  const prevChainLenRef = useRef(roomState.wordChain.length);
  const prevStatusRef = useRef<string | null>(null);
  const lastAcceptedIdRef = useRef<number | null>(null);
  const lastRejectedIdRef = useRef<number | null>(null);
  const lastChatIdRef = useRef<string | null>(null);
  const lastChatSentAtRef = useRef<number>(0);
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
    if (
      roomState.status === "active" &&
      prevStatusRef.current !== "active"
    ) {
      playMatchStart();
      setWordInput("");
      setCaretPos(0);
      setEventBanner(null);
      lastTickTurnSecRef.current = null;
      lastTickMatchSecRef.current = null;
    }
    prevStatusRef.current = roomState.status;
  }, [roomState.status]);

  // Clear input as soon as a word is accepted, without touching keyboard focus
  useEffect(() => {
    if (roomState.wordChain.length > prevChainLenRef.current) {
      setWordInput("");
      setCaretPos(0);
      onClearRejectedReason();
      lastTickTurnSecRef.current = null;
    }
    prevChainLenRef.current = roomState.wordChain.length;
  }, [roomState.wordChain.length, onClearRejectedReason]);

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

  // Sound + banner on server turn timeout event
  useEffect(() => {
    const ev = roomState.lastEvent;
    if (!ev || ev.timestamp === lastEventTsRef.current) return;
    lastEventTsRef.current = ev.timestamp;

    if (ev.type === "turn_timeout") {
      playTurnTimeout();
      setEventBanner(ev.message);
      const timer = setTimeout(() => setEventBanner(null), 3500);
      return () => clearTimeout(timer);
    }
  }, [roomState.lastEvent]);

  // Sound on incoming quick chat message
  useEffect(() => {
    const latest = chatMessages[chatMessages.length - 1];
    if (!latest || latest.id === lastChatIdRef.current) return;
    lastChatIdRef.current = latest.id;
    playChatPop(latest.playerId === currentPlayer.id);
  }, [chatMessages, currentPlayer.id]);

  // Scroll chat to newest bubble smoothly
  useEffect(() => {
    scrollChatToBottom(true);
  }, [roomState.wordChain.length, chatMessages.length, isMyTurn, scrollChatToBottom]);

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

  // Merge game words & quick chat messages chronologically
  const feedItems = useMemo(() => {
    type FeedItem =
      | { kind: "word"; entry: WordEntry; sortKey: number }
      | { kind: "chat"; msg: ChatMessage; sortKey: number };

    const items: FeedItem[] = [
      ...roomState.wordChain.map((entry) => ({
        kind: "word" as const,
        entry,
        sortKey: entry.timestamp,
      })),
      ...chatMessages.map((msg) => ({
        kind: "chat" as const,
        msg,
        sortKey: msg.timestamp,
      })),
    ];

    return items.sort((a, b) => a.sortKey - b.sortKey);
  }, [roomState.wordChain, chatMessages]);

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
    onSubmitWord(wordInput.trim());
  }, [isMyTurn, wordInput, roomState.status, onSubmitWord]);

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
  };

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
        ? `Type a word start with ${requiredLetter}`
        : "Type any word to start..."
      : `Waiting for ${opponent?.name || "Opponent"}...`;

  return (
    <div
      onPointerDown={() => unlockAudio()}
      className="fixed inset-x-0 top-0 flex w-full flex-col bg-neutral-950 select-none overflow-hidden"
      style={{ height: viewportHeight ? `${viewportHeight}px` : "100dvh" }}
    >
      {/* 1. TOP HEADER: 30s Turn Ring | Match Clock + Sound Toggle | Player Scores */}
      <header className="relative bg-black px-3 py-2 text-white z-20 flex items-center justify-between gap-2 shadow-md shrink-0">
        {/* Left: Circular 30s Turn Countdown Timer */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="relative flex h-10 w-10 items-center justify-center">
            <svg className="h-10 w-10 -rotate-90 transform" viewBox="0 0 36 36">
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
              className={`absolute font-mono text-xs font-black ${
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
          <span
            className={`text-[10px] font-extrabold uppercase tracking-wider ${
              isMyTurn ? "text-sky-400" : "text-emerald-400"
            }`}
          >
            {isMyTurn ? "YOUR\nTURN" : "THEIR\nTURN"}
          </span>
        </div>

        {/* Center: Match Clock + Sound Mute Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-sm font-black ${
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

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-neutral-900 text-xs text-neutral-300 transition active:scale-90 hover:bg-neutral-800"
          >
            {muted ? "🔇" : "🔊"}
          </button>
        </div>

        {/* Right: Word Scores (only player name truncates; score never truncates) */}
        <div className="flex flex-col items-end min-w-0 flex-1 max-w-[140px] sm:max-w-[180px]">
          <div className="flex items-center justify-end gap-1 w-full text-xs leading-tight">
            <span className="truncate font-semibold text-sky-300">You</span>
            <span className="shrink-0 font-mono font-black text-sky-400">
              {currentPlayer.score}
            </span>
            <span className="shrink-0 text-[10px] text-neutral-500">pts</span>
          </div>
          <div className="mt-0.5 flex items-center justify-end gap-1 w-full text-[11px] leading-tight">
            <span className="truncate font-medium text-emerald-300">
              {opponent?.name || "Opp"}
            </span>
            <span className="shrink-0 font-mono font-black text-emerald-400">
              {opponent?.score || 0}
            </span>
            <span className="shrink-0 text-[10px] text-neutral-500">pts</span>
          </div>
        </div>

        {/* Thin Linear Turn Progress Bar below header */}
        <div className="absolute bottom-0 left-0 h-[3px] w-full bg-neutral-900">
          <div
            className={`h-full transition-all duration-150 ease-linear ${
              turnTimeLeft <= 5 ? "bg-rose-500" : "bg-amber-400"
            }`}
            style={{ width: `${turnPercent}%` }}
          />
        </div>
      </header>

      {/* 2. CHAT STREAM (Honeycomb hexagon background) */}
      <main
        ref={chatContainerRef}
        className="honeycomb-bg relative flex-1 overflow-y-auto overscroll-contain px-4 py-5 space-y-4"
      >
        {eventBanner && (
          <div className="sticky top-0 z-10 mx-auto max-w-xs rounded-full bg-amber-500 px-3.5 py-1.5 text-center text-xs font-bold text-black shadow-md">
            ⏱ {eventBanner}
          </div>
        )}

        {feedItems.length === 0 ? (
          <div className="my-auto flex flex-col items-center justify-center text-center py-12 opacity-85">
            <div className="rounded-2xl bg-white/90 px-4 py-3 shadow-xs border border-neutral-200">
              <p className="text-xs font-bold text-neutral-700 uppercase tracking-wider">
                {Math.round(roomState.matchDurationSeconds / 60)}-Minute Match Started!
              </p>
              <p className="mt-1 text-sm text-neutral-600">
                {isMyTurn
                  ? "Your turn! Send any valid word to kick off the chain."
                  : `Waiting for ${opponent?.name || "opponent"} to send the first word.`}
              </p>
            </div>
          </div>
        ) : (
          feedItems.map((item, index) => {
            if (item.kind === "chat") {
              const { msg } = item;
              const isMe = msg.playerId === currentPlayer.id;
              const emojiOnly = isPureEmoji(msg.text);

              return (
                <div
                  key={`chat-${msg.id}`}
                  className={`flex ${isMe ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-full border shadow-xs backdrop-blur-xs ${
                      emojiOnly ? "px-3 py-1.5 text-xl leading-none" : "px-3 py-1.5 text-xs font-semibold"
                    } ${
                      isMe
                        ? "border-sky-300 bg-sky-100/95 text-sky-950"
                        : "border-emerald-300 bg-emerald-100/95 text-emerald-950"
                    }`}
                  >
                    {!emojiOnly && <span className="text-[11px] opacity-70">💬</span>}
                    <span>{msg.text}</span>
                  </div>
                </div>
              );
            }

            const { entry } = item;
            const isMe = entry.playerId === currentPlayer.id;

            if (isMe) {
              return (
                <div key={`word-${index}-${entry.timestamp}`} className="flex items-center justify-end gap-2.5">
                  <div className="flex flex-col items-end max-w-[75%]">
                    <div className="relative rounded-2xl bg-[#0284c7] px-4 py-2.5 text-base font-semibold text-white shadow-sm break-words max-w-full">
                      {entry.word}
                      <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-l-[8px] border-l-[#0284c7]" />
                    </div>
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
              <div key={`word-${index}-${entry.timestamp}`} className="flex items-center justify-start gap-2.5">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-emerald-100 shadow-xs">
                  <svg className="h-6 w-6 text-emerald-700" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
                  </svg>
                </div>

                <div className="flex flex-col items-start max-w-[75%]">
                  <div className="relative rounded-2xl bg-[#059669] px-4 py-2.5 text-base font-semibold text-white shadow-sm break-words max-w-full">
                    {entry.word}
                    <span className="absolute -left-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-r-[8px] border-r-[#059669]" />
                  </div>
                  <span className="mt-0.5 text-[10px] font-bold text-neutral-500 ml-2">
                    +{entry.score} pts
                  </span>
                </div>
              </div>
            );
          })
        )}

        {/* Typing indicator when it's opponent's turn */}
        {roomState.status === "active" && !isMyTurn && (
          <div className="flex items-center gap-2.5 pt-1 animate-pulse">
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
      <footer className="relative bg-black px-3 pt-1.5 pb-2 sm:pb-3 shadow-2xl border-t border-neutral-900 z-30 shrink-0">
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
              isMyTurn ? "bg-neutral-800 text-white" : "bg-neutral-900 text-neutral-500"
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
            className={`relative flex flex-1 items-center rounded-md px-3.5 py-2.5 shadow-inner min-h-[44px] cursor-text overflow-hidden transition-colors ${
              isMyTurn ? "bg-white" : "bg-neutral-100"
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
                <span className="text-neutral-400 truncate flex items-center">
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
              onBlur={() => setIsFocused(false)}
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
    </div>
  );
}

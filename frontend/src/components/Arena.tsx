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
import { UserAvatar } from "./UserAvatar";
import type { ChatMessage, Player, RoomState, SpectatorCheerEvent } from "../types/game";

const SPECTATOR_CHEER_EMOJIS = ["🔥", "👏", "🤯", "❤️", "🎉", "⚡"];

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

const OPPONENT_THEMES = [
  {
    bubbleBg: "bg-[#059669]",
    bubbleArrow: "border-r-[#059669]",
    typingBg: "bg-[#059669]/90",
    typingArrow: "border-r-[#059669]/90",
    avatarBorder: "border-emerald-500 bg-emerald-100 text-emerald-700",
    cardActive: "border-emerald-400 bg-emerald-500/15 shadow-[0_0_10px_rgba(16,185,129,0.28)]",
    textAccent: "text-emerald-400",
    popoverBorder: "border-emerald-400 bg-emerald-950/95",
    popoverArrow: "border-b-emerald-400",
    nameTag: "text-emerald-700",
  },
  {
    bubbleBg: "bg-[#7c3aed]",
    bubbleArrow: "border-r-[#7c3aed]",
    typingBg: "bg-[#7c3aed]/90",
    typingArrow: "border-r-[#7c3aed]/90",
    avatarBorder: "border-violet-500 bg-violet-100 text-violet-700",
    cardActive: "border-violet-400 bg-violet-500/15 shadow-[0_0_10px_rgba(139,92,246,0.28)]",
    textAccent: "text-violet-400",
    popoverBorder: "border-violet-400 bg-violet-950/95",
    popoverArrow: "border-b-violet-400",
    nameTag: "text-violet-700",
  },
  {
    bubbleBg: "bg-[#d97706]",
    bubbleArrow: "border-r-[#d97706]",
    typingBg: "bg-[#d97706]/90",
    typingArrow: "border-r-[#d97706]/90",
    avatarBorder: "border-amber-500 bg-amber-100 text-amber-700",
    cardActive: "border-amber-400 bg-amber-500/15 shadow-[0_0_10px_rgba(245,158,11,0.28)]",
    textAccent: "text-amber-400",
    popoverBorder: "border-amber-400 bg-amber-950/95",
    popoverArrow: "border-b-amber-400",
    nameTag: "text-amber-700",
  },
];

interface ArenaProps {
  roomState: RoomState;
  currentPlayer: Player | null;
  isConnected: boolean;
  rejectedReason: string | null;
  rejectedId: number | null;
  lastAcceptedWord: {
    word: string;
    score: number;
    speedBonus: number;
    nextLetter: string;
    playerId: string;
    playerName: string;
    id: number;
  } | null;
  latestChatMessage: ChatMessage | null;
  latestSpectatorCheer?: SpectatorCheerEvent | null;
  typingDrafts: Record<string, string>;
  onSubmitWord: (word: string) => void;
  onTypingChange: (isTyping: boolean, draft?: string) => void;
  onSendQuickChat: (text: string) => void;
  onSpectatorCheer?: (emoji: string) => void;
  onOfferDraw: () => void;
  onRespondDraw: (accept: boolean) => void;
  onQuitMatch: () => void;
  onLeaveSpectate?: () => void;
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
  latestSpectatorCheer,
  typingDrafts,
  onSubmitWord,
  onTypingChange,
  onSendQuickChat,
  onSpectatorCheer,
  onOfferDraw,
  onRespondDraw,
  onQuitMatch,
  onLeaveSpectate,
  onClearRejectedReason,
}: ArenaProps) {
  const [wordInput, setWordInput] = useState("");
  const [caretPos, setCaretPos] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [turnTimeLeft, setTurnTimeLeft] = useState<number>(roomState.turnDurationSeconds);
  const [matchTimeLeft, setMatchTimeLeft] = useState<number>(roomState.matchDurationSeconds);
  const [eventBanner, setEventBanner] = useState<string | null>(null);
  const [speedBonusBanner, setSpeedBonusBanner] = useState<string | null>(null);
  const [reactionsByPlayer, setReactionsByPlayer] = useState<Record<string, ChatMessage>>({});
  const [peekWord, setPeekWord] = useState<string | null>(null);
  const [peekLoading, setPeekLoading] = useState(false);
  const [peekData, setPeekData] = useState<WordMeaningResult | null>(null);
  const [showMatchMenu, setShowMatchMenu] = useState(false);
  const [showQuickChat, setShowQuickChat] = useState(false);
  const [showSpectatorsList, setShowSpectatorsList] = useState(false);
  const [floatingCheers, setFloatingCheers] = useState<
    Array<SpectatorCheerEvent & { leftPercent: number }>
  >([]);
  const [confirmQuitOpen, setConfirmQuitOpen] = useState(false);
  const [pasteBlockedMsg, setPasteBlockedMsg] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [viewportTop, setViewportTop] = useState<number>(0);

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
  const lastCheerIdRef = useRef<string | null>(null);
  const lastCheerSentAtRef = useRef<number>(0);
  const cheerTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const reactionTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const typingIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pasteBlockedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speedBonusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevIsMyTurnRef = useRef<boolean>(false);
  const isCurrentlyTypingRef = useRef<boolean>(false);
  const lastEventTsRef = useRef<number | null>(null);
  const lastTickTurnSecRef = useRef<number | null>(null);
  const lastTickMatchSecRef = useRef<number | null>(null);

  const isSpectator = !currentPlayer;
  const currentPlayerId = currentPlayer?.id ?? null;
  const isMyTurn = Boolean(currentPlayerId) && roomState.currentTurnPlayerId === currentPlayerId;
  const isMultiPlayer = roomState.players.length > 2;
  const rightSidePlayerId = currentPlayerId ?? (!isMultiPlayer ? roomState.players[1]?.id ?? null : null);
  const opponent = currentPlayerId
    ? roomState.players.find((p) => p.id !== currentPlayerId)
    : roomState.players[0];
  const activeTurnPlayer = roomState.players.find(
    (p) => p.id === roomState.currentTurnPlayerId
  );

  // Assign stable opponent accent index per non-right-side player
  const opponentThemeIndexMap = new Map<string, number>();
  let oppThemeCounter = 0;
  for (const p of roomState.players) {
    if (p.id !== rightSidePlayerId) {
      opponentThemeIndexMap.set(p.id, oppThemeCounter % OPPONENT_THEMES.length);
      oppThemeCounter++;
    }
  }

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
    if (!smooth) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    el.scrollTo({
      top: el.scrollHeight,
      behavior: "smooth",
    });
  }, []);

  const stopTypingSignal = useCallback(() => {
    if (typingIdleTimerRef.current) {
      clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (isCurrentlyTypingRef.current) {
      isCurrentlyTypingRef.current = false;
      onTypingChange(false, "");
    }
  }, [onTypingChange]);

  const notifyPasteBlocked = useCallback((customMsg?: string) => {
    playWordRejected();
    setPasteBlockedMsg(customMsg || "Copy-paste & auto-complete disabled! Type letter by letter.");
    if (pasteBlockedTimerRef.current) clearTimeout(pasteBlockedTimerRef.current);
    pasteBlockedTimerRef.current = setTimeout(() => {
      setPasteBlockedMsg(null);
      pasteBlockedTimerRef.current = null;
    }, 2200);
  }, []);

  // Cleanup timers on unmount
  useEffect(() => {
    const reactionTimers = reactionTimersRef.current;
    const cheerTimers = cheerTimersRef.current;
    return () => {
      reactionTimers.forEach((timer) => clearTimeout(timer));
      reactionTimers.clear();
      cheerTimers.forEach((timer) => clearTimeout(timer));
      cheerTimers.clear();
      if (typingIdleTimerRef.current) clearTimeout(typingIdleTimerRef.current);
      if (pasteBlockedTimerRef.current) clearTimeout(pasteBlockedTimerRef.current);
      if (speedBonusTimerRef.current) clearTimeout(speedBonusTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if ((roomState.spectatorCount || 0) === 0 && showSpectatorsList) {
      setShowSpectatorsList(false);
    }
  }, [roomState.spectatorCount, showSpectatorsList]);

  useEffect(() => {
    if (!latestSpectatorCheer || latestSpectatorCheer.id === lastCheerIdRef.current) return;
    lastCheerIdRef.current = latestSpectatorCheer.id;
    const leftPercent = 16 + Math.floor(Math.random() * 68);
    const cheerId = latestSpectatorCheer.id;

    setFloatingCheers((prev) => [...prev.slice(-11), { ...latestSpectatorCheer, leftPercent }]);
    const timer = setTimeout(() => {
      cheerTimersRef.current.delete(timer);
      setFloatingCheers((prev) => prev.filter((item) => item.id !== cheerId));
    }, 2250);
    cheerTimersRef.current.add(timer);
  }, [latestSpectatorCheer]);

  const roomHasBot = Boolean(roomState.isSoloBot || roomState.players.some((p) => p.isBot));

  // Lock Arena height and top offset to mobile visualViewport (and exit fullscreen so keyboard resize works)
  useEffect(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }

    const vv = window.visualViewport;
    if (!vv) return;

    const syncViewport = () => {
      setViewportHeight(vv.height);
      setViewportTop(vv.offsetTop || 0);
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
      setSpeedBonusBanner(null);
      setReactionsByPlayer({});
      setShowMatchMenu(false);
      setShowQuickChat(false);
      setConfirmQuitOpen(false);
      lastTickTurnSecRef.current = null;
      lastTickMatchSecRef.current = null;
    }
    if (roomState.status !== "active") {
      stopTypingSignal();
      setShowMatchMenu(false);
      setShowQuickChat(false);
      setConfirmQuitOpen(false);
    }
    prevStatusRef.current = roomState.status;
  }, [roomState.status, stopTypingSignal]);

  // Clear partial draft when turn ends and keep input ready when turn returns (without toggling readOnly)
  useEffect(() => {
    if (!isMyTurn) {
      setWordInput("");
      setCaretPos(0);
    } else if (
      roomState.status === "active" &&
      !prevIsMyTurnRef.current &&
      !peekWord &&
      !confirmQuitOpen
    ) {
      inputRef.current?.focus({ preventScroll: true });
    }
    prevIsMyTurnRef.current = isMyTurn;
  }, [isMyTurn, roomState.status, peekWord, confirmQuitOpen]);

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

  // Sound + speed bonus toast on word accepted
  useEffect(() => {
    if (!lastAcceptedWord || lastAcceptedWord.id === lastAcceptedIdRef.current) return;
    lastAcceptedIdRef.current = lastAcceptedWord.id;
    const isMine = Boolean(currentPlayerId) && lastAcceptedWord.playerId === currentPlayerId;
    playWordAccepted(isMine);

    if (isMine && lastAcceptedWord.speedBonus > 0) {
      setSpeedBonusBanner(`⚡ +${lastAcceptedWord.speedBonus} Speed Bonus!`);
      if (speedBonusTimerRef.current) clearTimeout(speedBonusTimerRef.current);
      speedBonusTimerRef.current = setTimeout(() => {
        setSpeedBonusBanner(null);
        speedBonusTimerRef.current = null;
      }, 1800);
    }
  }, [lastAcceptedWord, currentPlayerId]);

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

    const senderId = latestChatMessage.playerId;
    const isMine = Boolean(currentPlayerId) && senderId === currentPlayerId;
    playChatPop(isMine);

    const existing = reactionTimersRef.current.get(senderId);
    if (existing) clearTimeout(existing);

    setReactionsByPlayer((prev) => ({ ...prev, [senderId]: latestChatMessage }));

    const timer = setTimeout(() => {
      reactionTimersRef.current.delete(senderId);
      setReactionsByPlayer((prev) => {
        if (!prev[senderId] || prev[senderId].id !== latestChatMessage.id) return prev;
        const next = { ...prev };
        delete next[senderId];
        return next;
      });
    }, 3000);
    reactionTimersRef.current.set(senderId, timer);
  }, [latestChatMessage, currentPlayerId]);

  // Sound + banner on server turn timeout, draw declined, or player exit event
  useEffect(() => {
    const ev = roomState.lastEvent;
    if (!ev || ev.timestamp === lastEventTsRef.current) return;
    lastEventTsRef.current = ev.timestamp;

    if (
      ev.type === "turn_timeout" ||
      ev.type === "draw_declined" ||
      ev.type === "player_left"
    ) {
      if (ev.type === "turn_timeout") {
        playTurnTimeout();
        stopTypingSignal();
      }
      setEventBanner(ev.message);
      const timer = setTimeout(() => setEventBanner(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [roomState.lastEvent, stopTypingSignal]);

  const anyOpponentTyping = Object.keys(typingDrafts).some((id) => id in typingDrafts);
  const firstTypingDraftValue = Object.values(typingDrafts).find((v) => v.length > 0) || "";

  // Scroll word chain smoothly when words arrive or opponent types live (keeps bubble visible above open keyboard)
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      scrollChatToBottom(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [roomState.wordChain.length, anyOpponentTyping, firstTypingDraftValue, scrollChatToBottom]);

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
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  }, [isMyTurn, wordInput, roomState.status, stopTypingSignal, onSubmitWord]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    unlockAudio();
    if (!isMyTurn || roomState.status !== "active") {
      e.target.value = "";
      return;
    }

    const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType || "";
    if (
      inputType.startsWith("insertFromPaste") ||
      inputType.startsWith("insertFromDrop") ||
      inputType.startsWith("insertFromYank") ||
      inputType === "insertReplacementText"
    ) {
      e.target.value = wordInput;
      notifyPasteBlocked();
      return;
    }

    const raw = e.target.value;
    const rawCaret = e.target.selectionStart ?? raw.length;
    const sanitizedBeforeCaret = raw.slice(0, rawCaret).replace(/[^a-zA-Z]/g, "");
    const sanitized = raw.replace(/[^a-zA-Z]/g, "").toLowerCase();

    // Reject multi-character bursts (e.g. Gboard suggestion pills, swipe words, or clipboard paste)
    if (sanitized.length - wordInput.length > 1) {
      e.target.value = wordInput;
      notifyPasteBlocked();
      return;
    }

    setWordInput(sanitized);
    setCaretPos(Math.min(sanitized.length, sanitizedBeforeCaret.length));
    if (rejectedReason) onClearRejectedReason();

    if (sanitized.length > 0) {
      isCurrentlyTypingRef.current = true;
      onTypingChange(true, sanitized);
      if (typingIdleTimerRef.current) clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = setTimeout(() => {
        isCurrentlyTypingRef.current = false;
        onTypingChange(false, "");
        typingIdleTimerRef.current = null;
      }, 3500);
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

  const speedBonusWindowActive =
    !roomHasBot &&
    roomState.status === "active" &&
    isMyTurn &&
    turnTimeLeft >= Math.max(1, maxTurnTime - 5);

  const inputPlaceholder =
    roomState.status !== "active"
      ? "Match finished!"
      : isSpectator
      ? `Spectating • Waiting for ${activeTurnPlayer?.name || "player"}...`
      : currentPlayer?.forfeited
      ? "You exited this match"
      : isMyTurn
      ? speedBonusWindowActive
        ? requiredLetter
          ? `⚡ Quick! Start with ${requiredLetter} (+4 bonus)`
          : "⚡ Quick! Any word (+4 bonus)"
        : requiredLetter
        ? `Your turn! Start with ${requiredLetter}`
        : "Your turn! Type any word..."
      : `Waiting for ${activeTurnPlayer?.name || opponent?.name || "Opponent"}...`;

  const typingPlayer =
    activeTurnPlayer && activeTurnPlayer.id !== currentPlayerId && activeTurnPlayer.id in typingDrafts
      ? activeTurnPlayer
      : roomState.players.find((p) => p.id !== currentPlayerId && p.id in typingDrafts);
  const typingDraft = typingPlayer ? typingDrafts[typingPlayer.id] ?? "" : "";

  const activeOfferer = roomState.drawOfferBy
    ? roomState.players.find((p) => p.id === roomState.drawOfferBy)
    : null;
  const activeNonForfeited = roomState.players.filter((p) => !p.forfeited);
  const drawAcceptedSet = new Set(roomState.drawAcceptedBy || (roomState.drawOfferBy ? [roomState.drawOfferBy] : []));
  const hasDrawOffer = roomState.status === "active" && Boolean(roomState.drawOfferBy);
  const iAcceptedDraw = Boolean(currentPlayerId) && hasDrawOffer && drawAcceptedSet.has(currentPlayerId!);
  const drawOfferedByMe = Boolean(currentPlayerId) && hasDrawOffer && roomState.drawOfferBy === currentPlayerId;
  const drawNeedsMyResponse = !isSpectator && hasDrawOffer && !iAcceptedDraw && !currentPlayer?.forfeited;
  const drawWaitingForOthers = !isSpectator && hasDrawOffer && iAcceptedDraw;

  // In 2P player mode keep Opponent Left / You Right; in Spectator or 3P/4P show exact turn order
  const orderedHeaderPlayers =
    !isSpectator && !isMultiPlayer && opponent && currentPlayer
      ? [opponent, currentPlayer]
      : roomState.players;

  const headerGridCols =
    orderedHeaderPlayers.length >= 4
      ? "grid-cols-4"
      : orderedHeaderPlayers.length === 3
      ? "grid-cols-3"
      : "grid-cols-2";

  return (
    <div
      onPointerDown={() => unlockAudio()}
      onCopy={(e) => {
        if (!isSpectator) e.preventDefault();
      }}
      onCut={(e) => {
        if (!isSpectator) e.preventDefault();
      }}
      onPaste={(e) => {
        if (!isSpectator) {
          e.preventDefault();
          notifyPasteBlocked();
        }
      }}
      className="fixed inset-x-0 flex w-full flex-col bg-neutral-950 select-none overflow-hidden"
      style={{
        top: `${viewportTop}px`,
        height: viewportHeight ? `${viewportHeight}px` : "100dvh",
        WebkitUserSelect: "none",
        userSelect: "none",
        WebkitTouchCallout: "none",
      }}
    >
      {/* 1. COMPACT TOP HEADER + SINGLE-ROW PLAYER BAR (2P / 3P / 4P) */}
      <div className="relative z-30 shrink-0 bg-black text-white shadow-md">
        {/* Row 1: Compact Turn Ring | Match Clock | Mute & Menu */}
        <div className="flex items-center justify-between px-2.5 py-1 border-b border-white/10">
          {/* Left: Compact 30s Turn Timer */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex h-7 w-7 items-center justify-center">
              <svg className="h-7 w-7 -rotate-90 transform" viewBox="0 0 36 36">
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
                className={`absolute font-mono text-[10px] font-black ${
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
            className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs font-black ${
              matchTimeLeft <= 10
                ? "border-rose-500/60 bg-rose-500/20 text-rose-300 animate-pulse"
                : matchTimeLeft <= 30
                ? "border-amber-400/50 bg-amber-400/15 text-amber-300"
                : "border-white/15 bg-neutral-900 text-amber-300"
            }`}
          >
            <span className="text-[11px]">⏱</span>
            <span>{formatClock(matchTimeLeft)}</span>
          </div>

          {/* Right: Spectator Count (tappable for viewer names) + Mute + Match Options or Leave Spectate */}
          <div className="relative flex items-center gap-1.5">
            {(roomState.spectatorCount || 0) > 0 && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  setShowMatchMenu(false);
                  setShowSpectatorsList((v) => !v);
                }}
                aria-label="Show who is spectating"
                className={`flex h-7 items-center gap-1 rounded-full border px-2 font-mono text-[10px] font-bold transition active:scale-95 ${
                  showSpectatorsList
                    ? "border-[#2EE59D]/60 bg-[#2EE59D]/15 text-[#7BFFC8]"
                    : "border-white/15 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
                }`}
              >
                <span>👀</span>
                <span>{roomState.spectatorCount}</span>
              </button>
            )}

            {showSpectatorsList && (roomState.spectatorCount || 0) > 0 && (
              <div
                onPointerDown={(e) => e.preventDefault()}
                className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-2xl border border-white/15 bg-neutral-900/95 p-2 shadow-2xl backdrop-blur-md animate-pop-in"
              >
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#7BFFC8]">
                    👀 Watching Live ({roomState.spectatorCount})
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setShowSpectatorsList(false)}
                    className="text-[11px] font-bold text-neutral-400 hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                <ul className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                  {(roomState.spectators || []).map((spec) => (
                    <li
                      key={spec.userId}
                      className="flex items-center gap-2 rounded-xl bg-black/40 px-2 py-1.5"
                    >
                      <UserAvatar
                        name={spec.displayName}
                        avatarColor={spec.avatarColor}
                        avatarEmoji={spec.avatarEmoji}
                        avatarImage={spec.avatarUrl}
                        size="xs"
                        className="!h-6 !w-6 !text-[10px]"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-bold text-white leading-tight">
                          {spec.displayName}
                        </p>
                        <p className="truncate text-[10px] text-[#7BFFC8]/80 leading-tight">
                          @{spec.username}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={toggleMute}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-neutral-900 text-xs text-neutral-200 transition active:scale-90 hover:bg-neutral-800"
            >
              {muted ? "🔇" : "🔊"}
            </button>

            {isSpectator ? (
              <button
                type="button"
                onClick={onLeaveSpectate}
                className="flex h-7 items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 text-[11px] font-bold text-rose-300 transition active:scale-90 hover:bg-rose-500/25"
              >
                Leave
              </button>
            ) : (
              roomState.status === "active" &&
              !currentPlayer?.forfeited && (
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setShowMatchMenu((v) => !v)}
                  aria-label="Match options"
                  className="relative flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-neutral-900 text-sm font-black text-neutral-200 transition active:scale-90 hover:bg-neutral-800"
                >
                  ⋯
                  {hasDrawOffer && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-black" />
                  )}
                </button>
              )
            )}

            {showMatchMenu && roomState.status === "active" && (
              <div
                onPointerDown={(e) => e.preventDefault()}
                className="absolute right-0 top-full mt-1.5 z-50 w-44 rounded-2xl border border-white/15 bg-neutral-900 p-1.5 shadow-2xl animate-pop-in"
              >
                {!roomHasBot && (
                  <button
                    type="button"
                    disabled={hasDrawOffer}
                    onClick={() => {
                      onOfferDraw();
                      setShowMatchMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-amber-300 transition hover:bg-white/10 disabled:opacity-45"
                  >
                    <span>🤝</span>
                    <span>
                      {drawOfferedByMe
                        ? "Draw Offered..."
                        : hasDrawOffer
                        ? "Draw Pending"
                        : "Offer Draw"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowMatchMenu(false);
                    setConfirmQuitOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-400 transition hover:bg-rose-500/15"
                >
                  <span>🚪</span>
                  <span>Exit Match</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Single-Row Compact Player Strip (2P, 3P, or 4P) with 3s Reaction Popovers */}
        <div
          className={`relative grid ${headerGridCols} gap-1.5 bg-neutral-950 px-2 py-1 border-b border-white/10`}
        >
          {orderedHeaderPlayers.map((p, idx) => {
            const pIsMe = Boolean(currentPlayerId) && p.id === currentPlayerId;
            const pIsRightSide = p.id === rightSidePlayerId;
            const pHasTurn = roomState.status === "active" && roomState.currentTurnPlayerId === p.id;
            const pIsTyping = !pIsMe && roomState.status === "active" && p.id in typingDrafts;
            const pDraft = pIsTyping ? typingDrafts[p.id] ?? "" : "";
            const themeIdx = opponentThemeIndexMap.get(p.id) ?? 0;
            const theme = OPPONENT_THEMES[themeIdx]!;
            const reaction = reactionsByPlayer[p.id];

            const activeCardClass = pIsRightSide
              ? "border-sky-400 bg-sky-500/20 shadow-[0_0_10px_rgba(56,189,248,0.28)]"
              : theme.cardActive;
            const scoreColorClass = pIsRightSide ? "text-sky-400" : theme.textAccent;

            const popoverAlignClass =
              idx === 0
                ? "left-0"
                : idx === orderedHeaderPlayers.length - 1
                ? "right-0"
                : "left-1/2 -translate-x-1/2";
            const popoverArrowClass =
              idx === 0
                ? "left-3"
                : idx === orderedHeaderPlayers.length - 1
                ? "right-3"
                : "left-1/2 -translate-x-1/2";

            return (
              <div
                key={p.id}
                className={`relative flex flex-col justify-center rounded-lg border px-2 py-1 min-w-0 transition-all ${
                  p.forfeited
                    ? "border-white/5 bg-neutral-900/40 opacity-45"
                    : pHasTurn
                    ? activeCardClass
                    : "border-white/10 bg-neutral-900/70 opacity-75"
                }`}
              >
                <div className="flex items-center justify-between gap-1 min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <UserAvatar
                      name={p.name}
                      avatarColor={p.avatarColor}
                      avatarEmoji={p.isBot ? "🤖" : p.avatarEmoji}
                      avatarImage={p.avatarUrl}
                      size="xs"
                      className="!h-4 !w-4 !text-[9px]"
                    />
                    <span className="truncate text-[11px] font-bold text-white leading-tight">
                      {pIsMe ? (isMultiPlayer ? "You" : `${p.name} (You)`) : p.name}
                    </span>
                  </div>
                  <span className={`shrink-0 font-mono text-xs font-black leading-tight ${scoreColorClass}`}>
                    {p.score}
                  </span>
                </div>

                <div className="mt-0.5 flex items-center justify-between gap-1 leading-none">
                  {p.forfeited ? (
                    <span className="text-[9px] font-bold text-neutral-500">Left</span>
                  ) : !p.connected ? (
                    <span className="text-[9px] font-bold text-amber-400 animate-pulse">
                      Offline
                    </span>
                  ) : pIsTyping ? (
                    <span className={`truncate text-[9px] font-bold ${scoreColorClass} animate-pulse`}>
                      {pDraft ? `typing "${pDraft}"` : "typing..."}
                    </span>
                  ) : pHasTurn ? (
                    <span
                      className={`text-[9px] font-extrabold ${
                        pIsMe ? "text-sky-300 animate-pulse" : scoreColorClass
                      }`}
                    >
                      {pIsMe ? "● YOUR TURN" : "● TURN"}
                    </span>
                  ) : (
                    <span className="text-[9px] font-medium text-neutral-500">Wait</span>
                  )}
                </div>

                {reaction && (
                  <div
                    key={`react-${p.id}-${reaction.id}`}
                    className={`pointer-events-none absolute top-full mt-1.5 z-40 w-max max-w-[170px] animate-pop-in ${popoverAlignClass}`}
                  >
                    <div
                      className={`relative inline-flex items-center rounded-xl border px-2.5 py-1 text-[11px] font-bold text-white shadow-xl ${
                        pIsMe
                          ? "border-sky-400 bg-sky-950/95"
                          : theme.popoverBorder
                      }`}
                    >
                      <span
                        className={`absolute -top-1.5 h-0 w-0 border-x-[5px] border-x-transparent border-b-[5px] ${popoverArrowClass} ${
                          pIsMe ? "border-b-sky-400" : theme.popoverArrow
                        }`}
                      />
                      <span className={isPureEmoji(reaction.text) ? "text-lg leading-none" : ""}>
                        {reaction.text}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Thin Linear Turn Progress Bar */}
        <div className="h-[2px] w-full bg-neutral-900">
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

      {/* 2. ROOMY WORD CHAIN STREAM ONLY (Honeycomb background + floating spectator cheers) */}
      <div className="relative flex flex-1 min-h-0 flex-col">
        <main
          ref={chatContainerRef}
          className="honeycomb-bg relative flex-1 overflow-y-auto overscroll-contain px-2.5 py-2 space-y-2"
        >
        {!isConnected && (
          <div className="sticky top-0 z-20 mx-auto max-w-xs rounded-full bg-rose-600 px-3 py-1 text-center text-[11px] font-bold text-white shadow-md animate-pulse">
            🔄 Connection lost — reconnecting...
          </div>
        )}

        {eventBanner && (
          <div className="sticky top-0 z-10 mx-auto max-w-xs rounded-full bg-amber-500 px-3 py-1 text-center text-[11px] font-bold text-black shadow-md">
            {eventBanner}
          </div>
        )}

        {speedBonusBanner && (
          <div className="sticky top-1 z-20 mx-auto max-w-xs rounded-full bg-emerald-500 px-3 py-1 text-center text-[11px] font-black text-black shadow-md animate-pop-in">
            {speedBonusBanner}
          </div>
        )}

        {drawNeedsMyResponse && (
          <div className="sticky top-1 z-20 mx-auto max-w-xs rounded-2xl border border-amber-400/50 bg-neutral-900/95 p-2.5 text-center text-white shadow-xl backdrop-blur-xs animate-pop-in">
            <p className="text-xs font-bold text-amber-300">
              🤝 {activeOfferer?.name || "Opponent"} offered a Draw
              {activeNonForfeited.length > 2
                ? ` (${drawAcceptedSet.size}/${activeNonForfeited.length})`
                : ""}
            </p>
            <div className="mt-2 flex items-center justify-center gap-2">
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

        {drawWaitingForOthers && (
          <div className="sticky top-1 z-10 mx-auto max-w-xs rounded-full border border-amber-400/40 bg-neutral-900/90 px-3 py-1 text-center text-[11px] font-bold text-amber-300 shadow-md">
            🤝 Draw pending ({drawAcceptedSet.size}/{activeNonForfeited.length} accepted)
          </div>
        )}

        {roomState.wordChain.length === 0 ? (
          <div className="my-auto flex flex-col items-center justify-center text-center py-6 opacity-90">
            <div className="rounded-2xl bg-white/90 px-3.5 py-2.5 shadow-xs border border-neutral-200">
              <p className="text-[11px] font-bold text-neutral-700 uppercase tracking-wider">
                {Math.round(roomState.matchDurationSeconds / 60)}-Minute Match • {roomState.players.length} Players
              </p>
              <p className="mt-0.5 text-xs text-neutral-600">
                {isMyTurn
                  ? "It's your turn! Send any valid word to start."
                  : `${activeTurnPlayer?.name || opponent?.name || "Opponent"}'s turn to start.`}
              </p>
            </div>
          </div>
        ) : (
          roomState.wordChain.map((entry, index) => {
            const isRightBubble = Boolean(rightSidePlayerId) && entry.playerId === rightSidePlayerId;
            const rightPlayer = isRightBubble
              ? roomState.players.find((p) => p.id === entry.playerId) || currentPlayer
              : null;

            if (isRightBubble && rightPlayer) {
              return (
                <div
                  key={`word-${index}-${entry.timestamp}`}
                  className="flex items-end justify-end gap-2"
                >
                  <div className="flex flex-col items-end max-w-[78%]">
                    <button
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void handlePeekWord(entry.word)}
                      className="relative rounded-2xl bg-[#0284c7] px-3.5 py-1.5 text-left text-sm sm:text-base font-semibold text-white shadow-sm break-words max-w-full transition active:scale-95"
                    >
                      {entry.word}
                      <span
                        className={`ml-1.5 text-[10px] font-bold ${
                          entry.speedBonus ? "text-amber-300" : "text-sky-100/80"
                        }`}
                      >
                        +{entry.score}
                        {entry.speedBonus ? "⚡" : ""}
                      </span>
                      <span className="absolute -right-1.5 bottom-2.5 h-0 w-0 border-y-[5px] border-y-transparent border-l-[7px] border-l-[#0284c7]" />
                    </button>
                  </div>

                  <UserAvatar
                    name={rightPlayer.name}
                    avatarColor={rightPlayer.avatarColor || "sky"}
                    avatarEmoji={rightPlayer.isBot ? "🤖" : rightPlayer.avatarEmoji}
                    avatarImage={rightPlayer.avatarUrl}
                    size="xs"
                    className="border-2 border-sky-500 shadow-xs"
                  />
                </div>
              );
            }

            const themeIdx = opponentThemeIndexMap.get(entry.playerId) ?? 0;
            const theme = OPPONENT_THEMES[themeIdx]!;
            const entryPlayer = roomState.players.find((p) => p.id === entry.playerId);

            return (
              <div
                key={`word-${index}-${entry.timestamp}`}
                className="flex items-end justify-start gap-2"
              >
                <UserAvatar
                  name={entry.playerName || "O"}
                  avatarColor={entryPlayer?.avatarColor}
                  avatarEmoji={entryPlayer?.isBot ? "🤖" : entryPlayer?.avatarEmoji}
                  avatarImage={entryPlayer?.avatarUrl}
                  size="xs"
                  className={`border-2 shadow-xs ${theme.avatarBorder}`}
                />

                <div className="flex flex-col items-start max-w-[78%]">
                  {isMultiPlayer && (
                    <span className={`ml-1 mb-0.5 text-[10px] font-extrabold leading-none ${theme.nameTag}`}>
                      {entry.playerName}
                    </span>
                  )}
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void handlePeekWord(entry.word)}
                    className={`relative rounded-2xl px-3.5 py-1.5 text-left text-sm sm:text-base font-semibold text-white shadow-sm break-words max-w-full transition active:scale-95 ${theme.bubbleBg}`}
                  >
                    {entry.word}
                    <span
                      className={`ml-1.5 text-[10px] font-bold ${
                        entry.speedBonus ? "text-amber-200" : "text-white/80"
                      }`}
                    >
                      +{entry.score}
                      {entry.speedBonus ? "⚡" : ""}
                    </span>
                    <span
                      className={`absolute -left-1.5 bottom-2.5 h-0 w-0 border-y-[5px] border-y-transparent border-r-[7px] ${theme.bubbleArrow}`}
                    />
                  </button>
                </div>
              </div>
            );
          })
        )}

        {roomState.wordChain.length === 1 && (
          <div className="text-center pt-0.5">
            <span className="inline-block rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-semibold text-neutral-500 border border-neutral-200/80">
              💡 Tap any word for its meaning
            </span>
          </div>
        )}

        {/* WhatsApp-style Typing Bubble: ONLY shown while an opponent (or watched player) is actively typing */}
        {typingPlayer && roomState.status === "active" && (
          (() => {
            const isRightTyping = Boolean(rightSidePlayerId) && typingPlayer.id === rightSidePlayerId;
            const themeIdx = opponentThemeIndexMap.get(typingPlayer.id) ?? 0;
            const theme = OPPONENT_THEMES[themeIdx]!;

            if (isRightTyping) {
              return (
                <div className="flex items-end justify-end gap-2 pt-0.5 animate-pop-in">
                  <div className="flex max-w-[78%] flex-col items-end">
                    <div
                      className={`relative max-w-full rounded-2xl bg-[#0284c7]/90 px-3.5 py-2 text-white shadow-sm ${
                        typingDraft ? "border border-dashed border-white/75" : ""
                      }`}
                    >
                      {typingDraft ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold tracking-wide lowercase break-all leading-tight">
                            {typingDraft}
                            <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-white/95 animate-pulse" />
                          </span>
                          <span className="flex shrink-0 items-center gap-0.5 opacity-80">
                            <span className="h-1 w-1 rounded-full bg-white animate-bounce" />
                            <span className="h-1 w-1 rounded-full bg-white animate-bounce [animation-delay:0.2s]" />
                            <span className="h-1 w-1 rounded-full bg-white animate-bounce [animation-delay:0.4s]" />
                          </span>
                        </div>
                      ) : (
                        <span className="flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce"></span>
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.2s]"></span>
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.4s]"></span>
                        </span>
                      )}
                      <span className="absolute -right-1.5 bottom-2.5 h-0 w-0 border-y-[5px] border-y-transparent border-l-[7px] border-l-[#0284c7]/90" />
                    </div>
                  </div>
                  <UserAvatar
                    name={typingPlayer.name}
                    avatarColor={typingPlayer.avatarColor || "sky"}
                    avatarEmoji={typingPlayer.isBot ? "🤖" : typingPlayer.avatarEmoji}
                    avatarImage={typingPlayer.avatarUrl}
                    size="xs"
                    className="border-2 border-sky-500 shadow-xs"
                  />
                </div>
              );
            }

            return (
              <div className="flex items-end gap-2 pt-0.5 animate-pop-in">
                <UserAvatar
                  name={typingPlayer.name}
                  avatarColor={typingPlayer.avatarColor}
                  avatarEmoji={typingPlayer.isBot ? "🤖" : typingPlayer.avatarEmoji}
                  avatarImage={typingPlayer.avatarUrl}
                  size="xs"
                  className={`border-2 shadow-xs ${theme.avatarBorder}`}
                />
                <div className="flex max-w-[78%] flex-col items-start">
                  {isMultiPlayer && (
                    <span className={`ml-1 mb-0.5 text-[10px] font-bold leading-none ${theme.nameTag}`}>
                      {typingPlayer.name}
                    </span>
                  )}
                  <div
                    className={`relative max-w-full rounded-2xl px-3.5 py-2 text-white shadow-sm ${theme.typingBg} ${
                      typingDraft ? "border border-dashed border-white/75" : ""
                    }`}
                  >
                    {typingDraft ? (
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-base font-bold tracking-wide lowercase break-all leading-tight">
                          {typingDraft}
                          <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-white/95 animate-pulse" />
                        </span>
                        <span className="flex shrink-0 items-center gap-0.5 opacity-80">
                          <span className="h-1 w-1 rounded-full bg-white animate-bounce" />
                          <span className="h-1 w-1 rounded-full bg-white animate-bounce [animation-delay:0.2s]" />
                          <span className="h-1 w-1 rounded-full bg-white animate-bounce [animation-delay:0.4s]" />
                        </span>
                      </div>
                    ) : (
                      <span className="flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce"></span>
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.2s]"></span>
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.4s]"></span>
                      </span>
                    )}
                    <span
                      className={`absolute -left-1.5 bottom-2.5 h-0 w-0 border-y-[5px] border-y-transparent border-r-[7px] ${theme.typingArrow}`}
                    />
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </main>

        {/* Silent Floating Spectator Cheers Overlay */}
        {floatingCheers.length > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden z-20"
          >
            {floatingCheers.map((cheer) => (
              <div
                key={cheer.id}
                style={{ left: `${cheer.leftPercent}%` }}
                className="animate-cheer-float absolute bottom-3 -translate-x-1/2 flex flex-col items-center"
              >
                <span className="text-3xl drop-shadow-md">{cheer.emoji}</span>
                <span className="mt-0.5 whitespace-nowrap rounded-full border border-white/15 bg-black/80 px-2 py-0.5 text-[10px] font-bold text-white shadow-md backdrop-blur-xs">
                  {cheer.spectatorName}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2.5 PINNED LIVE OPPONENT TYPING STRIP (Always visible above input bar even with open keyboard) */}
      {typingPlayer && roomState.status === "active" && !isMyTurn && (
        (() => {
          const themeIdx = opponentThemeIndexMap.get(typingPlayer.id) ?? 0;
          const theme = OPPONENT_THEMES[themeIdx]!;
          return (
            <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-neutral-900 px-3 py-1 text-xs text-white shrink-0 z-30">
              <span className="truncate font-semibold text-neutral-300">
                <span className={`font-bold ${theme.textAccent}`}>{typingPlayer.name}</span>{" "}
                is typing
              </span>
              <div className="flex items-center gap-1.5 min-w-0 max-w-[60%]">
                {typingDraft ? (
                  <span className="font-mono text-sm font-black tracking-wide text-emerald-300 lowercase truncate">
                    {typingDraft}
                    <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-emerald-300 animate-pulse" />
                  </span>
                ) : (
                  <span className="flex items-center gap-1 py-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0.2s]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0.4s]" />
                  </span>
                )}
              </div>
            </div>
          );
        })()
      )}

      {/* 3. SLIM BOTTOM BAR (Spectator bar + Live Cheer strip when watching, Input + Quick Chat when playing) */}
      {isSpectator ? (
        <footer className="relative border-t border-[#2EE59D]/30 bg-black px-3 py-2 shadow-2xl z-30 shrink-0">
          {roomState.status === "active" && onSpectatorCheer && (
            <div className="mb-2 flex items-center justify-between gap-1 rounded-xl border border-white/10 bg-neutral-900/90 px-2 py-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 pl-1">
                Cheer Live
              </span>
              <div className="flex items-center gap-1">
                {SPECTATOR_CHEER_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      const now = Date.now();
                      if (now - lastCheerSentAtRef.current < 550) return;
                      lastCheerSentAtRef.current = now;
                      onSpectatorCheer(emoji);
                    }}
                    aria-label={`Send cheer ${emoji}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-black/50 text-base transition active:scale-90 hover:border-[#2EE59D]/50 hover:bg-[#2EE59D]/15"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#2EE59D]/40 bg-[#2EE59D]/15 font-serif text-lg font-black text-[#7BFFC8]">
                {requiredLetter || "★"}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#7BFFC8]">
                    Spectating #{roomState.roomCode}
                  </span>
                </div>
                <p className="truncate text-xs font-semibold text-neutral-300">
                  {roomState.status !== "active"
                    ? "Match finished"
                    : typingPlayer
                    ? `${typingPlayer.name} is typing${typingDraft ? `: ${typingDraft}` : "..."}`
                    : `${activeTurnPlayer?.name || "Player"}'s turn${
                        requiredLetter ? ` • Start with ${requiredLetter}` : ""
                      }`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onLeaveSpectate}
              className="shrink-0 rounded-xl border border-white/15 bg-neutral-900 px-3.5 py-2 text-xs font-bold text-white transition active:scale-95 hover:bg-neutral-800"
            >
              Back to Lobby
            </button>
          </div>
        </footer>
      ) : (
        <footer
          className={`relative bg-black px-2.5 py-1.5 shadow-2xl z-30 shrink-0 transition-colors ${
            isMyTurn && roomState.status === "active"
              ? "border-t-2 border-sky-500"
              : "border-t border-neutral-900"
          }`}
        >
        {(pasteBlockedMsg || rejectedReason) && (
          <div className="absolute -top-10 left-3 right-3 rounded-xl bg-rose-600 px-3 py-1.5 text-center text-xs font-bold text-white shadow-lg animate-shake">
            {pasteBlockedMsg ? `🚫 ${pasteBlockedMsg}` : `⚠️ ${rejectedReason}`}
          </div>
        )}

        {/* Floating Quick Chat & Emoji Drawer (doesn't eat screen space when closed) */}
        {showQuickChat && (
          <div
            onPointerDown={(e) => e.preventDefault()}
            className="no-scrollbar absolute bottom-full left-0 right-0 flex items-center gap-1.5 overflow-x-auto border-t border-white/10 bg-black/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-xs animate-pop-in"
          >
            {QUICK_CHAT_OPTIONS.map((text) => (
              <button
                key={text}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  handleQuickChatClick(text);
                  setShowQuickChat(false);
                }}
                className="shrink-0 rounded-full border border-white/15 bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-200 transition active:scale-90 hover:bg-neutral-800"
              >
                {text}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          {/* Starting Letter Badge */}
          <div
            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg shadow-xs transition-colors ${
              isMyTurn && roomState.status === "active"
                ? "bg-[#0284c7] text-white ring-2 ring-sky-400/50"
                : "bg-neutral-900 text-neutral-500"
            }`}
          >
            <span className="font-serif text-xl font-black tracking-tight">
              {requiredLetter || "★"}
            </span>
          </div>

          {/* 1-Tap Quick Chat Drawer Toggle */}
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowQuickChat((v) => !v)}
            aria-label="Toggle quick chat reactions"
            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border text-base transition active:scale-90 ${
              showQuickChat
                ? "border-sky-400 bg-sky-500/20 text-white"
                : "border-white/15 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
            }`}
          >
            😊
          </button>

          {/* Visible text layer + transparent input overlay (inputMode="url" disables mobile keyboard word predictions without triggering Password Manager) */}
          <div
            onClick={() => {
              unlockAudio();
              inputRef.current?.focus();
            }}
            className={`relative flex flex-1 items-center rounded-md px-3 py-1.5 shadow-inner min-h-[38px] cursor-text overflow-hidden transition-all ${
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
                <span className="truncate flex items-center text-neutral-500 text-sm font-semibold">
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
              inputMode="text"
              name={`otp_word_${roomState.roomCode}`}
              value={wordInput}
              readOnly={roomState.status !== "active"}
              onFocus={() => {
                unlockAudio();
                setIsFocused(true);
              }}
              onBlur={() => {
                setIsFocused(false);
                stopTypingSignal();
              }}
              onChange={handleInputChange}
              onBeforeInput={(e) => {
                if (!isMyTurn || roomState.status !== "active") {
                  e.preventDefault();
                  return;
                }
                const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType || "";
                if (
                  inputType.startsWith("insertFromPaste") ||
                  inputType.startsWith("insertFromDrop") ||
                  inputType.startsWith("insertFromYank") ||
                  inputType === "insertReplacementText"
                ) {
                  e.preventDefault();
                  notifyPasteBlocked();
                }
              }}
              onPaste={(e) => {
                e.preventDefault();
                notifyPasteBlocked();
              }}
              onCopy={(e) => e.preventDefault()}
              onCut={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
              onSelect={(e) => syncCaretFromInput(e.currentTarget)}
              onKeyUp={(e) => syncCaretFromInput(e.currentTarget)}
              onClick={(e) => syncCaretFromInput(e.currentTarget)}
              onKeyDown={(e) => {
                const keyLower = e.key.toLowerCase();
                if ((e.ctrlKey || e.metaKey) && (keyLower === "v" || keyLower === "c" || keyLower === "x")) {
                  e.preventDefault();
                  if (keyLower === "v") notifyPasteBlocked();
                  return;
                }
                if (e.shiftKey && e.key === "Insert") {
                  e.preventDefault();
                  notifyPasteBlocked();
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitCurrentWord();
                }
              }}
              enterKeyHint="send"
              autoComplete="one-time-code"
              aria-autocomplete="none"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
              aria-label={inputPlaceholder}
              style={{
                WebkitTextFillColor: "transparent",
                WebkitUserSelect: "none",
                userSelect: "none",
                WebkitTouchCallout: "none",
              }}
              className="absolute inset-0 h-full w-full bg-transparent text-transparent caret-transparent text-base focus:outline-none cursor-text select-none"
            />
          </div>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submitCurrentWord}
            disabled={!isMyTurn || !wordInput.trim() || roomState.status !== "active"}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#0ea5e9] text-white shadow-md transition active:scale-90 disabled:opacity-40 hover:bg-[#0284c7]"
            aria-label="Send Word"
          >
            <svg
              className="h-4 w-4 transform translate-x-0.5 -rotate-45"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
            </svg>
          </button>
        </div>
        </footer>
      )}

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
              {activeNonForfeited.length > 2 ? (
                <>Leaving now forfeits your spot while the remaining players continue.</>
              ) : (
                <>
                  Leaving now counts as a forfeit and awards the win to{" "}
                  <span className="font-semibold text-emerald-400">
                    {activeNonForfeited.find((p) => p.id !== currentPlayerId)?.name ||
                      opponent?.name ||
                      "your opponent"}
                  </span>
                  .
                </>
              )}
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

"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { VoiceSignalPayload } from "../hooks/useGameSocket";
import { useVoiceChat } from "../hooks/useVoiceChat";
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
import { WordTile } from "./WordBrand";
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
    bubbleBg: "bg-gradient-to-br from-emerald-600/95 to-teal-700/95 border border-emerald-300/30 shadow-[0_4px_16px_rgba(16,185,129,0.18)]",
    typingBg: "bg-emerald-950/90 border border-dashed border-emerald-400/60",
    avatarBorder: "border-emerald-400 bg-emerald-950 text-emerald-300",
    cardActive: "border-emerald-400/80 bg-emerald-500/15 shadow-[0_0_16px_rgba(46,229,157,0.24)]",
    textAccent: "text-emerald-300",
    popoverBorder: "border-emerald-400/70 bg-[#081C15]/95",
    popoverArrow: "border-b-emerald-400/70",
    nameTag: "text-emerald-300",
  },
  {
    bubbleBg: "bg-gradient-to-br from-violet-600/95 to-purple-700/95 border border-violet-300/30 shadow-[0_4px_16px_rgba(139,92,246,0.18)]",
    typingBg: "bg-violet-950/90 border border-dashed border-violet-400/60",
    avatarBorder: "border-violet-400 bg-violet-950 text-violet-300",
    cardActive: "border-violet-400/80 bg-violet-500/15 shadow-[0_0_16px_rgba(139,92,246,0.24)]",
    textAccent: "text-violet-300",
    popoverBorder: "border-violet-400/70 bg-[#170F2E]/95",
    popoverArrow: "border-b-violet-400/70",
    nameTag: "text-violet-300",
  },
  {
    bubbleBg: "bg-gradient-to-br from-amber-600/95 to-orange-700/95 border border-amber-300/30 shadow-[0_4px_16px_rgba(245,158,11,0.18)]",
    typingBg: "bg-amber-950/90 border border-dashed border-amber-400/60",
    avatarBorder: "border-amber-400 bg-amber-950 text-amber-300",
    cardActive: "border-amber-400/80 bg-amber-500/15 shadow-[0_0_16px_rgba(245,158,11,0.24)]",
    textAccent: "text-amber-300",
    popoverBorder: "border-amber-400/70 bg-[#231708]/95",
    popoverArrow: "border-b-amber-400/70",
    nameTag: "text-amber-300",
  },
];

function ChainedWordText({ word, isRight }: { word: string; isRight?: boolean }) {
  const clean = word.toLowerCase();
  if (clean.length < 2) {
    return <span className="font-bold tracking-wide">{clean}</span>;
  }
  const head = clean[0];
  const mid = clean.slice(1, -1);
  const tail = clean[clean.length - 1];
  return (
    <span className="inline-flex items-baseline font-semibold tracking-wide">
      <span className="font-extrabold text-white/95 underline decoration-white/35 decoration-2 underline-offset-4">
        {head}
      </span>
      <span className="text-white/95">{mid}</span>
      <span
        className={`ml-[1px] inline-flex items-center justify-center rounded px-1 py-0 font-mono text-[0.92em] font-black uppercase ${
          isRight
            ? "bg-white/20 text-amber-200 ring-1 ring-white/25"
            : "bg-black/25 text-amber-200 ring-1 ring-white/20"
        }`}
      >
        {tail}
      </span>
    </span>
  );
}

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
  peerMicStates?: Record<string, boolean>;
  onSubmitWord: (word: string) => void;
  onTypingChange: (isTyping: boolean, draft?: string) => void;
  onSendQuickChat: (text: string) => void;
  onSpectatorCheer?: (emoji: string) => void;
  onOfferDraw: () => void;
  onRespondDraw: (accept: boolean) => void;
  onQuitMatch: () => void;
  onLeaveSpectate?: () => void;
  onClearRejectedReason: () => void;
  onSendVoiceState?: (isMicOn: boolean) => void;
  onSendVoiceSignal?: (targetPlayerId: string, signal: VoiceSignalPayload) => void;
  onSetVoiceSignalHandler?: (
    handler: ((fromPlayerId: string, signal: VoiceSignalPayload) => void) | null
  ) => void;
  onSendVoiceAudio?: (pcm: ArrayBuffer) => void;
  onSetVoiceAudioHandler?: (
    handler: ((fromPlayerId: string, pcm: ArrayBuffer | Uint8Array) => void) | null
  ) => void;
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
  peerMicStates = {},
  onSubmitWord,
  onTypingChange,
  onSendQuickChat,
  onSpectatorCheer,
  onOfferDraw,
  onRespondDraw,
  onQuitMatch,
  onLeaveSpectate,
  onClearRejectedReason,
  onSendVoiceState,
  onSendVoiceSignal,
  onSetVoiceSignalHandler,
  onSendVoiceAudio,
  onSetVoiceAudioHandler,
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
  const [flaggedNotice, setFlaggedNotice] = useState<string | null>(null);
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
  const eventBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualTapCaretRef = useRef<{ idx: number; until: number } | null>(null);
  const prevIsMyTurnRef = useRef<boolean>(false);
  const isCurrentlyTypingRef = useRef<boolean>(false);
  const lastEventTsRef = useRef<number | null>(null);
  const lastTickTurnSecRef = useRef<number | null>(null);
  const lastTickMatchSecRef = useRef<number | null>(null);

  const isSpectator = !currentPlayer;
  const currentPlayerId = currentPlayer?.id ?? null;
  const isMyTurn = Boolean(currentPlayerId) && roomState.currentTurnPlayerId === currentPlayerId;
  const humanPlayersCount = roomState.players.filter((p) => !p.isBot && !p.forfeited).length;
  const hasVoiceChat = Boolean(
    !isSpectator &&
      currentPlayer &&
      !currentPlayer.isBot &&
      !currentPlayer.forfeited &&
      humanPlayersCount >= 2 &&
      onSendVoiceState &&
      onSendVoiceSignal &&
      onSetVoiceSignalHandler
  );

  const {
    isMicOn,
    isSpeakerMuted,
    micBusy,
    voiceError,
    autoplayBlocked,
    peerMicStates: voiceMicStates,
    speakingByPlayer,
    toggleMic,
    toggleSpeaker,
    retryAudioPlayback,
  } = useVoiceChat({
    enabled: hasVoiceChat,
    myPlayerId: currentPlayerId,
    players: roomState.players,
    peerMicStates,
    sendVoiceState: onSendVoiceState || (() => {}),
    sendVoiceSignal: onSendVoiceSignal || (() => {}),
    setVoiceSignalHandler: onSetVoiceSignalHandler || (() => {}),
    sendVoiceAudio: onSendVoiceAudio || (() => {}),
    setVoiceAudioHandler: onSetVoiceAudioHandler || (() => {}),
  });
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
      if (eventBannerTimerRef.current) clearTimeout(eventBannerTimerRef.current);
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
      if (eventBannerTimerRef.current) clearTimeout(eventBannerTimerRef.current);
      eventBannerTimerRef.current = setTimeout(() => {
        setEventBanner(null);
        eventBannerTimerRef.current = null;
      }, 2800);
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

  // Keep visible text scrolled while typing at the end (don't yank scroll when editing mid-word)
  useEffect(() => {
    const el = visibleTextRef.current;
    if (el && caretPos >= wordInput.length) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [wordInput, caretPos]);

  // Real-time Turn Countdown + Tick sound on last 4 seconds of your turn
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
        seconds <= 4 &&
        lastTickTurnSecRef.current !== seconds
      ) {
        lastTickTurnSecRef.current = seconds;
        playTick(seconds <= 2);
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
    if (rejectedReason) {
      onClearRejectedReason();
      setFlaggedNotice(null);
    }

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

  const handleFlagRejectedWord = useCallback(
    async (reason: string) => {
      const match = reason.match(/"([A-Z]+)"/i);
      const word = match?.[1]?.toLowerCase() || "";
      if (!word) return;
      try {
        await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            category: "missing_word",
            flaggedWord: word,
            context: `arena_room:${roomState.roomCode}`,
          }),
        });
        setFlaggedNotice(`Flagged "${word.toUpperCase()}" ✓`);
        setTimeout(() => setFlaggedNotice(null), 2200);
      } catch {
        // Ignore transient failure
      }
    },
    [roomState.roomCode]
  );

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
    const guard = manualTapCaretRef.current;
    if (guard && Date.now() < guard.until) {
      if (el.selectionStart !== guard.idx || el.selectionEnd !== guard.idx) {
        try {
          el.setSelectionRange(guard.idx, guard.idx);
        } catch {
          // Ignore selection errors
        }
      }
      return;
    }
    const pos = el.selectionStart ?? wordInput.length;
    setCaretPos(Math.min(wordInput.length, pos));
  };

  const placeCaretFromTap = (clientX: number) => {
    const input = inputRef.current;
    const textWrap = visibleTextRef.current;
    if (!input) return;

    let targetIdx = wordInput.length;
    if (textWrap && wordInput.length > 0) {
      const charNodes = textWrap.querySelectorAll<HTMLElement>("[data-char-idx]");
      if (charNodes.length > 0) {
        targetIdx = charNodes.length;
        for (let i = 0; i < charNodes.length; i++) {
          const rect = charNodes[i]!.getBoundingClientRect();
          const midpoint = rect.left + rect.width / 2;
          if (clientX < midpoint) {
            targetIdx = i;
            break;
          }
        }
      }
    }

    manualTapCaretRef.current = { idx: targetIdx, until: Date.now() + 180 };
    setCaretPos(targetIdx);
    try {
      input.setSelectionRange(targetIdx, targetIdx);
    } catch {
      // Ignore selection errors
    }
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      try {
        el.setSelectionRange(targetIdx, targetIdx);
      } catch {
        // Ignore selection errors
      }
      setCaretPos(targetIdx);
    });
  };

  const maxTurnTime = roomState.turnDurationSeconds || 15;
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
      onPointerDown={() => {
        unlockAudio();
        if (hasVoiceChat) retryAudioPlayback();
      }}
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
      className={`arena-grid-bg fixed inset-x-0 flex w-full flex-col select-none overflow-hidden ${
        roomState.status === "active" && matchTimeLeft <= 10
          ? "ring-2 ring-inset ring-rose-500/40"
          : ""
      }`}
      style={{
        top: `${viewportTop}px`,
        height: viewportHeight ? `${viewportHeight}px` : "100dvh",
        WebkitUserSelect: "none",
        userSelect: "none",
        WebkitTouchCallout: "none",
      }}
    >
      {/* 1. COMPACT TACTICAL TOP HUD + SINGLE-ROW PLAYER BAR (2P / 3P / 4P) */}
      <div className="relative z-30 shrink-0 border-b border-white/10 bg-[#0A110F]/95 text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-xl">
        {/* Row 1: Compact Turn Ring | Match Clock | Spectators, Mute & Menu */}
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between border-b border-white/[0.08] px-2.5 py-1.5">
          {/* Left: Compact 15s Turn Timer + Word Counter */}
          <div className="flex items-center gap-2">
            <div className="relative flex h-7 w-7 items-center justify-center">
              <svg className="h-7 w-7 -rotate-90 transform" viewBox="0 0 36 36">
                <path
                  className="text-white/10"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className={`transition-all duration-200 ease-linear ${
                    turnTimeLeft <= 3
                      ? "text-rose-500 animate-pulse"
                      : turnTimeLeft <= 6
                      ? "text-amber-400"
                      : isMyTurn
                      ? "text-sky-400"
                      : "text-[#2EE59D]"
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
                  turnTimeLeft <= 3
                    ? "text-rose-400"
                    : turnTimeLeft <= 6
                    ? "text-amber-300"
                    : "text-white"
                }`}
              >
                {turnTimeLeft}s
              </span>
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10.5px] font-bold text-white/75">
              {roomState.wordChain.length} {roomState.wordChain.length === 1 ? "word" : "words"}
            </span>
          </div>

          {/* Center: Match Clock */}
          <div
            className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs font-black shadow-inner ${
              matchTimeLeft <= 10
                ? "border-rose-500/60 bg-rose-500/20 text-rose-300 animate-pulse"
                : matchTimeLeft <= 30
                ? "border-amber-400/50 bg-amber-400/15 text-amber-300"
                : "border-white/15 bg-white/[0.05] text-amber-200"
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
                    : "border-white/15 bg-white/[0.05] text-white/80 hover:bg-white/10"
                }`}
              >
                <span>👀</span>
                <span>{roomState.spectatorCount}</span>
              </button>
            )}

            {showSpectatorsList && (roomState.spectatorCount || 0) > 0 && (
              <div
                onPointerDown={(e) => e.preventDefault()}
                className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-2xl border border-white/15 bg-[#0D1513]/95 p-2 shadow-2xl backdrop-blur-xl animate-pop-in"
              >
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#7BFFC8]">
                    👀 Watching Live ({roomState.spectatorCount})
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setShowSpectatorsList(false)}
                    className="text-[11px] font-bold text-white/50 hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                <ul className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                  {(roomState.spectators || []).map((spec) => (
                    <li
                      key={spec.userId}
                      className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-black/40 px-2 py-1.5"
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
            {hasVoiceChat && (
              <>
                <button
                  type="button"
                  disabled={micBusy}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => void toggleMic()}
                  aria-label={isMicOn ? "Mute microphone" : "Unmute microphone"}
                  title={isMicOn ? "Mic ON (tap to mute)" : "Mic OFF (tap to talk)"}
                  className={`flex h-7 items-center gap-1 rounded-full border px-2 text-[10px] font-extrabold transition active:scale-90 disabled:opacity-50 ${
                    isMicOn
                      ? speakingByPlayer[currentPlayerId || ""]
                        ? "border-[#7BFFC8] bg-[#2EE59D] text-[#04140D] shadow-[0_0_12px_rgba(46,229,157,0.65)] animate-pulse"
                        : "border-[#2EE59D]/70 bg-[#2EE59D]/20 text-[#7BFFC8]"
                      : "border-white/15 bg-white/[0.05] text-white/70 hover:bg-white/10"
                  }`}
                >
                  {isMicOn ? (
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" x2="12" y1="19" y2="22" />
                    </svg>
                  ) : (
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="2" x2="22" y1="2" y2="22" />
                      <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
                      <path d="M5 10v2a7 7 0 0 0 12 5" />
                      <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
                      <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
                      <line x1="12" x2="12" y1="19" y2="22" />
                    </svg>
                  )}
                  <span className="hidden sm:inline">{isMicOn ? "Mic" : "Muted"}</span>
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={toggleSpeaker}
                  aria-label={isSpeakerMuted ? "Unmute players voice" : "Mute players voice"}
                  title={isSpeakerMuted ? "Voice Speaker OFF" : "Voice Speaker ON"}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] transition active:scale-90 ${
                    isSpeakerMuted
                      ? "border-rose-400/50 bg-rose-500/20 text-rose-300"
                      : "border-white/15 bg-white/[0.05] text-white/80 hover:bg-white/10"
                  }`}
                >
                  {isSpeakerMuted ? "🎧✕" : "🎧"}
                </button>
              </>
            )}

            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={toggleMute}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-xs text-white/85 transition active:scale-90 hover:bg-white/10"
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
                  className="relative flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-sm font-black text-white/85 transition active:scale-90 hover:bg-white/10"
                >
                  ⋯
                  {hasDrawOffer && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-[#0A110F]" />
                  )}
                </button>
              )
            )}

            {showMatchMenu && roomState.status === "active" && (
              <div
                onPointerDown={(e) => e.preventDefault()}
                className="absolute right-0 top-full mt-1.5 z-50 w-44 rounded-2xl border border-white/15 bg-[#0D1513]/95 p-1.5 shadow-2xl backdrop-blur-xl animate-pop-in"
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
          className={`relative mx-auto grid w-full max-w-2xl ${headerGridCols} gap-1.5 px-2 py-1.5`}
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
              ? "border-sky-400/80 bg-sky-500/15 shadow-[0_0_16px_rgba(56,189,248,0.22)]"
              : theme.cardActive;
            const scoreColorClass = pIsRightSide ? "text-sky-300" : theme.textAccent;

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

            const pHasMic = Boolean(voiceMicStates[p.id]);
            const pIsSpeaking = Boolean(speakingByPlayer[p.id]) && pHasMic;

            return (
              <div
                key={p.id}
                className={`relative flex flex-col justify-center rounded-xl border px-2.5 py-1.5 min-w-0 transition-all ${
                  p.forfeited
                    ? "border-white/5 bg-white/[0.02] opacity-45"
                    : pHasTurn
                    ? activeCardClass
                    : "border-white/10 bg-white/[0.04] opacity-80"
                } ${pIsSpeaking ? "ring-2 ring-[#2EE59D]/80" : ""}`}
              >
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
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
                    <span className="text-[9px] font-bold text-white/35">Left</span>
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
                      className={`text-[9px] font-extrabold tracking-wide ${
                        pIsMe ? "text-sky-300 animate-pulse" : scoreColorClass
                      }`}
                    >
                      {pIsMe ? "● YOUR TURN" : "● TURN"}
                    </span>
                  ) : (
                    <span className="text-[9px] font-medium text-white/40">Wait</span>
                  )}

                  {pHasMic && !p.forfeited && (
                    <span
                      className={`shrink-0 text-[9px] font-black ${
                        pIsSpeaking ? "text-[#7BFFC8] animate-pulse" : "text-emerald-300/80"
                      }`}
                    >
                      {pIsSpeaking ? "🎙️ Speaking" : "🎙️"}
                    </span>
                  )}
                </div>

                {reaction && (
                  <div
                    key={`react-${p.id}-${reaction.id}`}
                    className={`pointer-events-none absolute top-full mt-1.5 z-40 w-max max-w-[170px] animate-pop-in ${popoverAlignClass}`}
                  >
                    <div
                      className={`relative inline-flex items-center rounded-xl border px-2.5 py-1 text-[11px] font-bold text-white shadow-xl backdrop-blur-md ${
                        pIsMe
                          ? "border-sky-400/75 bg-sky-950/95"
                          : theme.popoverBorder
                      }`}
                    >
                      <span
                        className={`absolute -top-1.5 h-0 w-0 border-x-[5px] border-x-transparent border-b-[5px] ${popoverArrowClass} ${
                          pIsMe ? "border-b-sky-400/75" : theme.popoverArrow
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
        <div className="h-[2.5px] w-full bg-white/[0.06]">
          <div
            className={`h-full transition-all duration-150 ease-linear ${
              turnTimeLeft <= 3
                ? "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]"
                : isMyTurn
                ? "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.55)]"
                : "bg-[#2EE59D] shadow-[0_0_8px_rgba(46,229,157,0.45)]"
            }`}
            style={{ width: `${turnPercent}%` }}
          />
        </div>
      </div>

      {/* 2. ROOMY DARK ARCADE WORD STREAM + FLOATING OVERLAYS */}
      <div className="relative flex flex-1 min-h-0 flex-col">
        {/* Non-blocking Floating Status Banners (never cover scrolled words or get stuck) */}
        {(eventBanner || speedBonusBanner || voiceError || autoplayBlocked || !isConnected) && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex flex-col items-center gap-1.5 px-3">
            {!isConnected && (
              <div className="max-w-xs rounded-full bg-rose-600/95 px-3 py-1 text-center text-[11px] font-bold text-white shadow-lg backdrop-blur-md animate-pulse">
                🔄 Connection lost — reconnecting...
              </div>
            )}
            {autoplayBlocked && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={retryAudioPlayback}
                className="pointer-events-auto max-w-xs rounded-full border border-[#7BFFC8]/60 bg-[#0D1513]/95 px-3.5 py-1 text-center text-[11px] font-extrabold text-[#7BFFC8] shadow-lg backdrop-blur-md animate-bounce"
              >
                🎧 Opponent mic is live — Tap to enable audio
              </button>
            )}
            {voiceError && (
              <div className="max-w-xs rounded-full border border-rose-400/50 bg-rose-600/95 px-3.5 py-1 text-center text-[11px] font-bold text-white shadow-lg backdrop-blur-md animate-pop-in">
                🎙️ {voiceError}
              </div>
            )}
            {eventBanner && (
              <div className="max-w-xs rounded-full border border-amber-300/40 bg-amber-500/95 px-3.5 py-1 text-center text-[11px] font-bold text-black shadow-lg backdrop-blur-md animate-pop-in">
                {eventBanner}
              </div>
            )}
            {speedBonusBanner && (
              <div className="max-w-xs rounded-full border border-[#7BFFC8]/50 bg-[#2EE59D]/95 px-3.5 py-1 text-center text-[11px] font-black text-[#04140D] shadow-lg backdrop-blur-md animate-pop-in">
                {speedBonusBanner}
              </div>
            )}
          </div>
        )}

        <main
          ref={chatContainerRef}
          className="relative flex-1 overflow-y-auto overscroll-contain px-2.5 py-3"
        >
          <div className="mx-auto flex w-full max-w-2xl flex-col space-y-2.5">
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
          <div className="my-auto flex flex-col items-center justify-center py-8 text-center">
            <div className="rounded-3xl border border-white/10 bg-white/[0.04] px-5 py-4 shadow-xl backdrop-blur-xl animate-pop-in">
              <div className="mb-2 flex justify-center gap-1.5">
                <WordTile ch="★" lit={isMyTurn} className="!h-9 !w-8 !text-base" />
              </div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#7BFFC8]">
                {Math.round(roomState.matchDurationSeconds / 60)}-Minute Match • {roomState.players.length} Players
              </p>
              <p className="mt-1 text-xs font-medium text-white/70">
                {isMyTurn
                  ? "It's your turn! Send any valid English word to kick off the chain."
                  : `${activeTurnPlayer?.name || opponent?.name || "Opponent"}'s turn to open the chain.`}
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
                  className="flex items-end justify-end gap-2 animate-tile-snap"
                >
                  <div className="flex max-w-[78%] flex-col items-end">
                    <button
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void handlePeekWord(entry.word)}
                      className="relative max-w-full break-words rounded-2xl rounded-br-sm border border-sky-300/35 bg-gradient-to-br from-[#0EA5E9] to-[#0284C7] px-3.5 py-2 text-left text-sm sm:text-base text-white shadow-[0_4px_16px_rgba(14,165,233,0.2)] transition active:scale-95 hover:brightness-110"
                    >
                      <ChainedWordText word={entry.word} isRight />
                      <span
                        className={`ml-2 inline-flex items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-black ${
                          entry.speedBonus || entry.word.length >= 8
                            ? "bg-amber-300/20 text-amber-200 ring-1 ring-amber-300/40"
                            : "bg-black/20 text-sky-100/90"
                        }`}
                      >
                        +{entry.score}
                        {entry.speedBonus ? "⚡" : entry.word.length >= 6 ? "★" : ""}
                      </span>
                    </button>
                  </div>

                  <UserAvatar
                    name={rightPlayer.name}
                    avatarColor={rightPlayer.avatarColor || "sky"}
                    avatarEmoji={rightPlayer.isBot ? "🤖" : rightPlayer.avatarEmoji}
                    avatarImage={rightPlayer.avatarUrl}
                    size="xs"
                    className="border-2 border-sky-400/80 shadow-md"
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
                className="flex items-end justify-start gap-2 animate-tile-snap"
              >
                <UserAvatar
                  name={entry.playerName || "O"}
                  avatarColor={entryPlayer?.avatarColor}
                  avatarEmoji={entryPlayer?.isBot ? "🤖" : entryPlayer?.avatarEmoji}
                  avatarImage={entryPlayer?.avatarUrl}
                  size="xs"
                  className={`border-2 shadow-md ${theme.avatarBorder}`}
                />

                <div className="flex max-w-[78%] flex-col items-start">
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
                    className={`relative max-w-full break-words rounded-2xl rounded-bl-sm px-3.5 py-2 text-left text-sm sm:text-base text-white transition active:scale-95 hover:brightness-110 ${theme.bubbleBg}`}
                  >
                    <ChainedWordText word={entry.word} />
                    <span
                      className={`ml-2 inline-flex items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-black ${
                        entry.speedBonus || entry.word.length >= 8
                          ? "bg-amber-300/20 text-amber-200 ring-1 ring-amber-300/40"
                          : "bg-black/25 text-white/85"
                      }`}
                    >
                      +{entry.score}
                      {entry.speedBonus ? "⚡" : entry.word.length >= 6 ? "★" : ""}
                    </span>
                  </button>
                </div>
              </div>
            );
          })
        )}

        {roomState.wordChain.length === 1 && (
          <div className="pt-0.5 text-center">
            <span className="inline-block rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-semibold text-white/60 backdrop-blur-xs">
              💡 Tap any word for its meaning
            </span>
          </div>
        )}

        {/* Live Typing Preview Bubble: ONLY shown while an opponent (or watched player) is actively typing */}
        {typingPlayer && roomState.status === "active" && (
          (() => {
            const isRightTyping = Boolean(rightSidePlayerId) && typingPlayer.id === rightSidePlayerId;
            const themeIdx = opponentThemeIndexMap.get(typingPlayer.id) ?? 0;
            const theme = OPPONENT_THEMES[themeIdx]!;

            if (isRightTyping) {
              return (
                <div className="flex items-end justify-end gap-2 pt-0.5 animate-pop-in">
                  <div className="flex max-w-[78%] flex-col items-end">
                    <div className="relative max-w-full rounded-2xl rounded-br-sm border border-dashed border-sky-400/65 bg-sky-950/90 px-3.5 py-2 text-white shadow-lg backdrop-blur-md">
                      {typingDraft ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold lowercase tracking-wide text-sky-200 break-all leading-tight">
                            {typingDraft}
                            <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-sky-300 animate-pulse" />
                          </span>
                          <span className="flex shrink-0 items-center gap-0.5 opacity-80">
                            <span className="h-1 w-1 rounded-full bg-sky-300 animate-bounce" />
                            <span className="h-1 w-1 rounded-full bg-sky-300 animate-bounce [animation-delay:0.2s]" />
                            <span className="h-1 w-1 rounded-full bg-sky-300 animate-bounce [animation-delay:0.4s]" />
                          </span>
                        </div>
                      ) : (
                        <span className="flex items-center gap-1 py-0.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-300 animate-bounce" />
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-300 animate-bounce [animation-delay:0.2s]" />
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-300 animate-bounce [animation-delay:0.4s]" />
                        </span>
                      )}
                    </div>
                  </div>
                  <UserAvatar
                    name={typingPlayer.name}
                    avatarColor={typingPlayer.avatarColor || "sky"}
                    avatarEmoji={typingPlayer.isBot ? "🤖" : typingPlayer.avatarEmoji}
                    avatarImage={typingPlayer.avatarUrl}
                    size="xs"
                    className="border-2 border-sky-400/80 shadow-md"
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
                  className={`border-2 shadow-md ${theme.avatarBorder}`}
                />
                <div className="flex max-w-[78%] flex-col items-start">
                  {isMultiPlayer && (
                    <span className={`ml-1 mb-0.5 text-[10px] font-bold leading-none ${theme.nameTag}`}>
                      {typingPlayer.name}
                    </span>
                  )}
                  <div
                    className={`relative max-w-full rounded-2xl rounded-bl-sm px-3.5 py-2 text-white shadow-lg backdrop-blur-md ${theme.typingBg}`}
                  >
                    {typingDraft ? (
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-base font-bold lowercase tracking-wide text-white break-all leading-tight">
                          {typingDraft}
                          <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-[#7BFFC8] animate-pulse" />
                        </span>
                        <span className="flex shrink-0 items-center gap-0.5 opacity-80">
                          <span className="h-1 w-1 rounded-full bg-[#7BFFC8] animate-bounce" />
                          <span className="h-1 w-1 rounded-full bg-[#7BFFC8] animate-bounce [animation-delay:0.2s]" />
                          <span className="h-1 w-1 rounded-full bg-[#7BFFC8] animate-bounce [animation-delay:0.4s]" />
                        </span>
                      </div>
                    ) : (
                      <span className="flex items-center gap-1 py-0.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-white/85 animate-bounce" />
                        <span className="h-1.5 w-1.5 rounded-full bg-white/85 animate-bounce [animation-delay:0.2s]" />
                        <span className="h-1.5 w-1.5 rounded-full bg-white/85 animate-bounce [animation-delay:0.4s]" />
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()
        )}
          </div>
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
            <div className="shrink-0 z-30 border-t border-white/10 bg-[#0A110F]/95 px-3 py-1 text-xs text-white backdrop-blur-md">
              <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2">
                <span className="truncate font-semibold text-white/70">
                  <span className={`font-bold ${theme.textAccent}`}>{typingPlayer.name}</span>{" "}
                  is typing
                </span>
                <div className="flex items-center gap-1.5 min-w-0 max-w-[60%]">
                  {typingDraft ? (
                    <span className="font-mono text-sm font-black tracking-wide text-[#7BFFC8] lowercase truncate">
                      {typingDraft}
                      <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-[#7BFFC8] animate-pulse" />
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 py-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#2EE59D] animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#2EE59D] animate-bounce [animation-delay:0.2s]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#2EE59D] animate-bounce [animation-delay:0.4s]" />
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      )}

      {/* 3. SLIM BOTTOM BAR (Spectator bar + Live Cheer strip when watching, Tactile Word-Tile Input + Quick Chat when playing) */}
      {isSpectator ? (
        <footer className="relative z-30 shrink-0 border-t border-[#2EE59D]/30 bg-[#0A110F]/95 px-3 py-2 shadow-2xl backdrop-blur-xl">
          <div className="mx-auto w-full max-w-2xl">
          {roomState.status === "active" && onSpectatorCheer && (
            <div className="mb-2 flex items-center justify-between gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-white/55">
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
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-black/40 text-base transition active:scale-90 hover:border-[#2EE59D]/50 hover:bg-[#2EE59D]/15"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <WordTile ch={requiredLetter || "★"} lit={roomState.status === "active"} className="!h-9 !w-8 !text-base shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#7BFFC8]">
                    Spectating #{roomState.roomCode}
                  </span>
                </div>
                <p className="truncate text-xs font-semibold text-white/75">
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
              className="shrink-0 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-white transition active:scale-95 hover:bg-white/[0.12]"
            >
              Back to Lobby
            </button>
          </div>
          </div>
        </footer>
      ) : (
        <footer
          className={`relative z-30 shrink-0 bg-[#0A110F]/95 px-2.5 py-2 shadow-2xl backdrop-blur-xl transition-colors ${
            isMyTurn && roomState.status === "active"
              ? "border-t-2 border-[#2EE59D]/80"
              : "border-t border-white/10"
          }`}
        >
        {(pasteBlockedMsg || rejectedReason || flaggedNotice) && (
          <div className="absolute -top-10 left-3 right-3 mx-auto flex max-w-md items-center justify-between gap-2 rounded-xl border border-rose-400/40 bg-rose-600/95 px-3 py-1.5 text-center text-xs font-bold text-white shadow-lg backdrop-blur-md animate-shake">
            <span className="min-w-0 flex-1 truncate">
              {flaggedNotice
                ? `🙌 ${flaggedNotice}`
                : pasteBlockedMsg
                ? `🚫 ${pasteBlockedMsg}`
                : `⚠️ ${rejectedReason}`}
            </span>
            {!pasteBlockedMsg &&
              !flaggedNotice &&
              rejectedReason &&
              rejectedReason.includes("not a recognized English word") && (
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void handleFlagRejectedWord(rejectedReason)}
                  className="shrink-0 rounded-lg bg-white/20 px-2 py-0.5 text-[10px] font-black text-white transition hover:bg-white/30"
                >
                  Flag word?
                </button>
              )}
          </div>
        )}

        {/* Floating Quick Chat & Emoji Drawer (doesn't eat screen space when closed) */}
        {showQuickChat && (
          <div
            onPointerDown={(e) => e.preventDefault()}
            className="no-scrollbar absolute bottom-full left-0 right-0 flex items-center gap-1.5 overflow-x-auto border-t border-white/10 bg-[#0D1513]/95 px-2.5 py-2 shadow-2xl backdrop-blur-xl animate-pop-in"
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
                className="shrink-0 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-white/90 transition active:scale-90 hover:bg-white/[0.14]"
              >
                {text}
              </button>
            ))}
          </div>
        )}

        <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
          {/* Tactile Scrabble Tile Badge for Starting Letter */}
          <WordTile
            key={`${requiredLetter || "any"}-${isMyTurn ? "on" : "off"}`}
            ch={requiredLetter || "★"}
            lit={isMyTurn && roomState.status === "active"}
            className={`!h-10 !w-9 shrink-0 !text-[19px] animate-tile-snap transition-opacity ${
              isMyTurn && roomState.status === "active" ? "opacity-100" : "opacity-65"
            }`}
          />

          {/* 1-Tap Quick Chat Drawer Toggle */}
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowQuickChat((v) => !v)}
            aria-label="Toggle quick chat reactions"
            className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border text-base transition active:scale-90 ${
              showQuickChat
                ? "border-[#2EE59D]/70 bg-[#2EE59D]/20 text-white"
                : "border-white/12 bg-white/[0.05] text-white/85 hover:bg-white/[0.1]"
            }`}
          >
            😊
          </button>

          {/* Visible Dark-Obsidian text layer + transparent input overlay (disables keyboard word predictions cleanly) */}
          <div
            onClick={(e) => {
              unlockAudio();
              inputRef.current?.focus();
              placeCaretFromTap(e.clientX);
            }}
            className={`relative flex flex-1 items-center rounded-xl px-3.5 py-1.5 min-h-[42px] cursor-text overflow-hidden transition-all ${
              isMyTurn && roomState.status === "active"
                ? "border border-[#2EE59D]/65 bg-[#121D1A] shadow-[0_0_16px_rgba(46,229,157,0.12)]"
                : "border border-white/10 bg-black/50"
            }`}
          >
            <div
              ref={visibleTextRef}
              className="pointer-events-none flex items-center w-full overflow-x-auto whitespace-nowrap text-base font-bold select-none"
            >
              {wordInput ? (
                <span className="inline-flex items-center font-mono tracking-wide text-white">
                  {Array.from(wordInput).map((ch, idx) => (
                    <span key={idx} className="inline-flex items-center">
                      {isFocused && caretPos === idx && (
                        <span className="-mx-[1px] inline-block h-5 w-[2px] bg-[#2EE59D] animate-pulse" />
                      )}
                      <span data-char-idx={idx}>{ch}</span>
                    </span>
                  ))}
                  {isFocused && caretPos >= wordInput.length && (
                    <span className="inline-block h-5 w-[2px] bg-[#2EE59D] animate-pulse" />
                  )}
                </span>
              ) : (
                <span
                  className={`truncate flex items-center text-sm font-semibold ${
                    isMyTurn && roomState.status === "active"
                      ? "text-white/55"
                      : "text-white/35"
                  }`}
                >
                  {isFocused && isMyTurn && (
                    <span className="inline-block w-[2px] h-5 bg-[#2EE59D] mr-[2px] animate-pulse" />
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
              onKeyUp={(e) => {
                manualTapCaretRef.current = null;
                syncCaretFromInput(e.currentTarget);
              }}
              onClick={(e) => {
                e.stopPropagation();
                unlockAudio();
                placeCaretFromTap(e.clientX);
              }}
              onTouchEnd={(e) => {
                const touch = e.changedTouches?.[0];
                if (touch) {
                  placeCaretFromTap(touch.clientX);
                }
              }}
              onKeyDown={(e) => {
                manualTapCaretRef.current = null;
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
                caretColor: "transparent",
                WebkitTextFillColor: "transparent",
                WebkitUserSelect: "none",
                userSelect: "none",
                WebkitTouchCallout: "none",
              }}
              className="absolute inset-0 h-full w-full bg-transparent px-3.5 font-mono text-base font-bold tracking-wide text-transparent caret-transparent focus:outline-none cursor-text select-none"
            />
          </div>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submitCurrentWord}
            disabled={!isMyTurn || !wordInput.trim() || roomState.status !== "active"}
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[#5CF5B8] to-[#22CF8B] text-[#04140D] shadow-[0_3px_0_#128457] transition active:translate-y-[1px] active:scale-95 disabled:opacity-35 disabled:shadow-none hover:brightness-105"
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
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl border border-white/15 bg-[#0D1513]/95 p-4 text-left text-white shadow-2xl backdrop-blur-2xl animate-pop-in"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-black uppercase tracking-wide text-[#7BFFC8]">
                  {peekWord}
                </h3>
                {peekData?.phonetic && (
                  <p className="text-xs font-mono text-white/45">{peekData.phonetic}</p>
                )}
              </div>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setPeekWord(null)}
                aria-label="Close definition"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-xs font-bold text-white/60 hover:bg-white/15 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 text-xs leading-relaxed text-white/85">
              {peekLoading ? (
                <p className="text-white/50 animate-pulse">Looking up definition...</p>
              ) : peekData?.found ? (
                <div className="space-y-2">
                  {peekData.partOfSpeech && (
                    <span className="inline-block rounded-full border border-[#2EE59D]/30 bg-[#2EE59D]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#7BFFC8] uppercase">
                      {peekData.partOfSpeech}
                    </span>
                  )}
                  <p>{peekData.definition}</p>
                  {peekData.example && (
                    <p className="italic text-white/55 border-l-2 border-[#2EE59D]/50 pl-2">
                      “{peekData.example}”
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-white/55">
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
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl border border-white/15 bg-[#0D1513]/95 p-5 text-center text-white shadow-2xl backdrop-blur-2xl animate-pop-in"
          >
            <div className="text-3xl">🚪</div>
            <h3 className="mt-1.5 text-base font-black text-white">Exit Match?</h3>
            <p className="mt-1 text-xs text-white/60">
              {activeNonForfeited.length > 2 ? (
                <>Leaving now forfeits your spot while the remaining players continue.</>
              ) : (
                <>
                  Leaving now counts as a forfeit and awards the win to{" "}
                  <span className="font-semibold text-[#7BFFC8]">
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
                className="flex-1 rounded-xl border border-white/15 bg-white/[0.06] py-2.5 text-xs font-bold text-white/85 transition active:scale-95 hover:bg-white/[0.12]"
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

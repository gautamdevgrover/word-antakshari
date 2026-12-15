"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getPlayerRank } from "../lib/rank";
import { unlockAudio } from "../lib/sound";
import {
  ArcadeBackdrop,
  FOCUS_RING,
  GLASS_CARD,
  HeroBrand,
  TactileButton,
  WordTile,
  cx,
} from "./WordBrand";
import { UserAvatar } from "./UserAvatar";
import type {
  BotDifficulty,
  LiveMatchSummary,
  MatchDurationSeconds,
  MaxPlayersOption,
  Player,
  PublicUserProfile,
  RoomState,
} from "../types/game";

interface LobbyProps {
  roomState: RoomState | null;
  currentPlayer: Player | null;
  isConnected: boolean;
  errorMessage: string | null;
  authUser: PublicUserProfile | null;
  pendingFriendRequests?: number;
  liveMatches?: LiveMatchSummary[];
  quickMatchSearching?: boolean;
  quickMatchQueuedAt?: number | null;
  quickMatchWaitingCount?: number;
  onlinePlayers?: number;
  dailySeedWord?: string | null;
  dailyCompletedToday?: boolean;
  onJoinQuickMatch?: (playerName: string) => void;
  onCancelQuickMatch?: () => void;
  onCreateRoom: (
    playerName: string,
    matchDurationSeconds: MatchDurationSeconds,
    maxPlayers: MaxPlayersOption
  ) => void;
  onCreateBotRoom: (
    playerName: string,
    matchDurationSeconds: MatchDurationSeconds,
    botDifficulty: BotDifficulty
  ) => void;
  onUpdateDuration: (matchDurationSeconds: MatchDurationSeconds) => void;
  onUpdateMaxPlayers: (maxPlayers: MaxPlayersOption) => void;
  onAddBot: (botDifficulty: BotDifficulty) => void;
  onRemoveBot: (botPlayerId: string) => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onSpectateRoom?: (roomCode: string) => void;
  onRefreshLiveMatches?: () => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
  onOpenFriends: (tab?: "friends" | "requests" | "search" | "leaderboard") => void;
  onOpenDaily?: () => void;
  onOpenFeedback?: () => void;
  onOpenRules?: () => void;
  onOpenPrivacy?: () => void;
}

const DURATION_OPTIONS: { value: MatchDurationSeconds; label: string }[] = [
  { value: 180, label: "3m" },
  { value: 300, label: "5m" },
  { value: 600, label: "10m" },
];

const PLAYER_COUNT_OPTIONS: { value: MaxPlayersOption; label: string }[] = [
  { value: 2, label: "2P" },
  { value: 3, label: "3P" },
  { value: 4, label: "4P" },
];

const BOT_DIFFICULTY_OPTIONS: { value: BotDifficulty; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
  { value: "insane", label: "Insane" },
];

const QUICK_BOT_BUTTONS: { value: BotDifficulty; short: string; label: string }[] = [
  { value: "easy", short: "Easy", label: "Easy" },
  { value: "medium", short: "Med", label: "Medium" },
  { value: "hard", short: "Hard", label: "Hard" },
  { value: "insane", short: "Titan", label: "Insane" },
];

function Chips<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
  mono,
  isOptionDisabled,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
  mono?: boolean;
  isOptionDisabled?: (val: T) => boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-[13px] font-medium text-white/60">{label}</legend>
      <div className={cx("grid gap-2", options.length >= 4 ? "grid-cols-4" : "grid-cols-3")}>
        {options.map((opt) => {
          const optDisabled = Boolean(disabled || isOptionDisabled?.(opt.value));
          const active = value === opt.value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              disabled={optDisabled}
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={cx(
                "h-11 rounded-xl border text-sm font-bold transition-all duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40",
                mono && "font-mono",
                active
                  ? "border-[#2EE59D]/70 bg-[#2EE59D]/[0.16] text-[#7BFFC8] shadow-[0_0_16px_-4px_rgba(46,229,157,0.35)]"
                  : "border-white/10 bg-black/30 text-white/60 enabled:hover:border-white/25 enabled:hover:text-white",
                FOCUS_RING
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function SeatTag({ tone, children }: { tone: "host" | "ready" | "bot"; children: string }) {
  const tones = {
    host: "bg-amber-300/[0.14] text-amber-200",
    ready: "bg-[#2EE59D]/[0.14] text-[#7BFFC8]",
    bot: "bg-cyan-300/[0.14] text-cyan-200",
  };
  return (
    <span className={cx("shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold", tones[tone])}>
      {children}
    </span>
  );
}

function Toast({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-32 z-40 flex justify-center px-4"
    >
      <span className="rounded-full border border-white/10 bg-[#15201D] px-4 py-2 text-sm font-medium text-white shadow-2xl">
        {text}
      </span>
    </div>
  );
}

export function Lobby({
  roomState,
  currentPlayer,
  isConnected,
  errorMessage,
  authUser,
  pendingFriendRequests = 0,
  liveMatches = [],
  quickMatchSearching = false,
  quickMatchQueuedAt = null,
  quickMatchWaitingCount = 0,
  onlinePlayers = 1,
  dailySeedWord = null,
  dailyCompletedToday = false,
  onJoinQuickMatch,
  onCancelQuickMatch,
  onCreateRoom,
  onCreateBotRoom,
  onUpdateDuration,
  onUpdateMaxPlayers,
  onAddBot,
  onRemoveBot,
  onJoinRoom,
  onSpectateRoom,
  onRefreshLiveMatches,
  onStartGame,
  onLeaveRoom,
  onOpenAuth,
  onOpenProfile,
  onOpenFriends,
  onOpenDaily,
  onOpenFeedback,
  onOpenRules,
  onOpenPrivacy,
}: LobbyProps) {
  const [playerName, setPlayerName] = useState("");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [matchDuration, setMatchDuration] = useState<MatchDurationSeconds>(300);
  const [maxPlayers, setMaxPlayers] = useState<MaxPlayersOption>(2);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("medium");
  const [mode, setMode] = useState<"quick" | "solo" | "create" | "join">("quick");
  const [searchElapsedSec, setSearchElapsedSec] = useState(0);
  const [joinError, setJoinError] = useState("");
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [installPrompt, setInstallPrompt] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null
  >(null);

  const notify = (text: string) => {
    setToast(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!quickMatchSearching) {
      setSearchElapsedSec(0);
      return;
    }
    const start = quickMatchQueuedAt || Date.now();
    const tick = () => setSearchElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [quickMatchSearching, quickMatchQueuedAt]);

  // Keep live match scores, word counts & timers fresh while browsing the Lobby
  useEffect(() => {
    if (roomState || !onRefreshLiveMatches) return;
    onRefreshLiveMatches();
    const timer = setInterval(() => {
      onRefreshLiveMatches();
    }, 5000);
    return () => clearInterval(timer);
  }, [roomState, onRefreshLiveMatches]);

  useEffect(() => {
    if (authUser?.displayName) {
      setPlayerName(authUser.displayName);
      localStorage.setItem("word_antakshari_name", authUser.displayName);
    }
  }, [authUser]);

  useEffect(() => {
    const saved = localStorage.getItem("word_antakshari_name");
    if (saved) setPlayerName(saved);

    const params = new URLSearchParams(window.location.search);
    const code = params.get("room");
    if (code) {
      setRoomCodeInput(code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5));
      setMode("join");
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(
        e as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
      );
    };
    const onInstalled = () => setInstallPrompt(null);

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const resolvedPlayerName =
    playerName.trim() || authUser?.displayName || authUser?.username || "Player";

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  const handleStartBot = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!isConnected) return;
    onCreateBotRoom(resolvedPlayerName, matchDuration, botDifficulty);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!isConnected) return;
    onCreateRoom(resolvedPlayerName, matchDuration, maxPlayers);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (roomCodeInput.length < 5) {
      setJoinError(`Enter all 5 characters. ${5 - roomCodeInput.length} to go.`);
      return;
    }
    setJoinError("");
    onJoinRoom(roomCodeInput.trim().toUpperCase(), resolvedPlayerName);
  };

  const copyText = async (text: string, doneMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(doneMsg);
    } catch {
      notify("Couldn't copy automatically.");
    }
  };

  const handleShareLink = async () => {
    if (!roomState) return;
    const shareUrl = `${window.location.origin}/?room=${roomState.roomCode}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Word Antakshari",
          text: `Join my Word Antakshari room: ${roomState.roomCode}`,
          url: shareUrl,
        });
        return;
      } catch {
        // Cancelled or fallback
      }
    }
    await copyText(shareUrl, "Link copied");
  };

  // Waiting Room View
  if (roomState && roomState.status === "waiting") {
    const isHost = currentPlayer?.id === roomState.hostId;
    const roomMaxPlayers = roomState.maxPlayers || 2;
    const emptySlots = Math.max(0, roomMaxPlayers - roomState.players.length);
    const canStart = isHost && roomState.players.length >= 2;
    const roomHasBot = roomState.players.some((p) => p.isBot);

    return (
      <ArcadeBackdrop>
        <main className="mx-auto w-full max-w-[430px] px-4 pb-40 pt-4 lg:grid lg:max-w-4xl lg:grid-cols-2 lg:items-start lg:gap-6 lg:px-8 lg:pt-12">
          <section>
            <button
              type="button"
              onClick={() => void copyText(roomState.roomCode, "Code copied")}
              aria-label={`Copy room code ${roomState.roomCode.split("").join(" ")}`}
              className={cx(
                GLASS_CARD,
                "group w-full px-4 pb-4 pt-4 text-center transition hover:border-[#2EE59D]/40 active:scale-[0.98]",
                FOCUS_RING
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-white/60 group-hover:text-[#7BFFC8]">
                <span>Room code, tap to copy</span>
                <span aria-hidden="true" className="text-xs opacity-60">📋</span>
              </span>
              <span aria-hidden="true" className="mt-3 flex justify-center gap-2">
                {roomState.roomCode.split("").map((ch, i) => (
                  <WordTile
                    key={`${ch}-${i}`}
                    ch={ch}
                    style={{ animationDelay: `${i * 0.14}s` }}
                    className="animate-tile-float !h-[58px] !w-[50px] !text-[32px] font-mono sm:!h-[62px] sm:!w-[54px] sm:!text-[34px]"
                  />
                ))}
              </span>
            </button>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <TactileButton variant="ghost" onClick={() => void handleShareLink()}>
                <span>🔗</span>
                <span>Share link</span>
              </TactileButton>
              <TactileButton
                variant="ghost"
                onClick={() => (authUser ? onOpenFriends("friends") : onOpenAuth())}
              >
                <span>👋</span>
                <span>Invite friend</span>
              </TactileButton>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mt-3 rounded-2xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 px-3.5 py-2.5 text-center text-xs font-semibold text-[#FFB3BE]"
              >
                {errorMessage}
              </div>
            )}
          </section>

          <div className="mt-4 space-y-4 lg:mt-0">
            <section className={cx(GLASS_CARD, "p-3.5")} aria-label="Players">
              <div className="mb-2.5 flex items-baseline justify-between px-1">
                <h2 className="text-base font-bold text-white">Players</h2>
                <span className="font-mono text-sm font-bold text-[#7BFFC8]">
                  {roomState.players.length}/{roomMaxPlayers}
                </span>
              </div>

              {isHost && (
                <div className="mb-3">
                  <Chips
                    label="Room size"
                    options={PLAYER_COUNT_OPTIONS}
                    value={roomMaxPlayers}
                    onChange={(next) => onUpdateMaxPlayers(next)}
                    isOptionDisabled={(val) => val < roomState.players.length}
                    mono
                  />
                </div>
              )}

              <ul className="space-y-2">
                {roomState.players.map((p) => {
                  const isRoomHost = p.id === roomState.hostId;
                  const isMe = p.id === currentPlayer?.id;
                  return (
                    <li
                      key={p.id}
                      className="flex h-14 items-center gap-3 rounded-2xl border border-white/10 bg-black/30 px-3 animate-tile-snap"
                    >
                      <UserAvatar
                        name={p.name}
                        avatarColor={p.avatarColor}
                        avatarEmoji={p.isBot ? "🤖" : p.avatarEmoji}
                        avatarImage={p.avatarUrl}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-white">
                        {p.name}
                        {isMe && <span className="font-medium text-white/45"> (you)</span>}
                      </span>
                      {isRoomHost ? (
                        <SeatTag tone="host">Host</SeatTag>
                      ) : p.isBot ? (
                        <SeatTag tone="bot">Bot</SeatTag>
                      ) : (
                        <SeatTag tone="ready">Ready</SeatTag>
                      )}
                      {p.isBot && isHost && (
                        <button
                          type="button"
                          aria-label={`Remove ${p.name}`}
                          onClick={() => onRemoveBot(p.id)}
                          className={cx(
                            "-mr-1 flex h-9 w-9 items-center justify-center rounded-lg text-white/50 transition hover:bg-[#FF4D67]/20 hover:text-[#FF8A9B]",
                            FOCUS_RING
                          )}
                        >
                          ✕
                        </button>
                      )}
                    </li>
                  );
                })}

                {Array.from({ length: emptySlots }, (_, i) => (
                  <li
                    key={`empty-${i}`}
                    className="flex h-14 items-center justify-between gap-2 rounded-2xl border border-dashed border-white/20 pl-3 pr-2"
                  >
                    {isHost ? (
                      <>
                        <span className="shrink-0 text-[13px] font-medium text-white/55">+ Add bot</span>
                        <span className="flex flex-wrap justify-end gap-1">
                          {QUICK_BOT_BUTTONS.map((b) => (
                            <button
                              key={b.value}
                              type="button"
                              aria-label={`Add ${b.label} bot`}
                              onClick={() => onAddBot(b.value)}
                              className={cx(
                                "h-8 min-w-[40px] rounded-lg border border-white/10 bg-white/[0.05] px-2 text-[11px] font-bold text-white/85 transition hover:border-cyan-300/60 hover:text-cyan-200",
                                b.value === "insane" && "border-rose-400/35 text-rose-200 hover:border-rose-300/70 hover:text-rose-100",
                                FOCUS_RING
                              )}
                            >
                              {b.short}
                            </button>
                          ))}
                        </span>
                      </>
                    ) : (
                      <span className="flex items-center gap-2 text-[13px] font-medium text-white/45">
                        <span className="h-2 w-2 rounded-full bg-[#2EE59D]/70 animate-ping" />
                        <span>Waiting for player {roomState.players.length + i + 1}…</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section className={cx(GLASS_CARD, "p-3.5")}>
              <Chips
                label={isHost ? "Match duration" : "Match duration (host picks)"}
                options={DURATION_OPTIONS}
                value={(roomState.matchDurationSeconds as MatchDurationSeconds) || 300}
                onChange={(next) => onUpdateDuration(next)}
                disabled={!isHost}
                mono
              />
              <p className="mt-3 text-center text-[12px] text-white/55">
                ⚡ {roomState.turnDurationSeconds}s per turn.{" "}
                {roomHasBot ? (
                  <>Speed bonus is off when playing with a Bot.</>
                ) : (
                  <>
                    PvP: answer within 5s for <b className="font-mono text-[#7BFFC8]">+4</b>
                  </>
                )}
              </p>
            </section>
          </div>
        </main>

        <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#070B0A]/85 backdrop-blur-xl">
          <div className="mx-auto max-w-[430px] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            <TactileButton
              disabled={!canStart}
              onClick={() => {
                unlockAudio();
                onStartGame();
              }}
            >
              {!isHost
                ? "Waiting for host to start"
                : canStart
                ? "Start Match"
                : "Add 1 more player to start"}
            </TactileButton>
            <button
              type="button"
              onClick={onLeaveRoom}
              className={cx(
                "mx-auto mt-1.5 block rounded px-3 py-2 text-[13px] font-medium text-white/45 transition hover:text-[#FF8A9B]",
                FOCUS_RING
              )}
            >
              Leave room
            </button>
          </div>
        </footer>
        <Toast text={toast} />
      </ArcadeBackdrop>
    );
  }

  // Home Lobby Screen
  const TABS: { id: "quick" | "solo" | "create" | "join"; label: string }[] = [
    { id: "quick", label: quickMatchWaitingCount > 0 ? "Quick ⚡•" : "Quick ⚡" },
    { id: "solo", label: "Solo 🤖" },
    { id: "create", label: "Create" },
    { id: "join", label: "Join" },
  ];

  return (
    <ArcadeBackdrop>
      <main className="mx-auto w-full max-w-[430px] px-4 pb-8 pt-3 lg:max-w-5xl lg:px-8 lg:pt-6">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={authUser ? onOpenProfile : onOpenAuth}
            className={cx(
              "flex h-11 min-w-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-1 pl-1 pr-2.5 transition hover:bg-white/[0.08]",
              FOCUS_RING
            )}
          >
            <UserAvatar
              name={authUser ? authUser.displayName : "?"}
              avatarColor={authUser?.avatarColor}
              avatarEmoji={authUser?.avatarEmoji}
              avatarImage={authUser?.avatarImage}
              size="sm"
            />
            <span className="truncate text-sm font-bold text-white">
              {authUser ? `@${authUser.username}` : "Sign in"}
            </span>
            {authUser && (() => {
              const rank = getPlayerRank(authUser);
              return (
                <span
                  className={cx(
                    "hidden shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold sm:inline-flex",
                    rank.badgeClass
                  )}
                >
                  {rank.icon} {rank.label}
                </span>
              );
            })()}
            {authUser && (
              <span
                className="shrink-0 rounded-full bg-amber-300/[0.12] px-2 py-0.5 font-mono text-[11px] font-bold text-amber-200"
                aria-label={`${authUser.wins} wins`}
              >
                🏆 {authUser.wins}
              </span>
            )}
            {authUser && authUser.currentStreak >= 2 && (
              <span
                className="shrink-0 rounded-full bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-rose-200"
                title="Active PvP Win Streak"
              >
                🔥{authUser.currentStreak}
              </span>
            )}
          </button>

          <nav className="flex shrink-0 gap-1.5">
            {authUser && (
              <button
                type="button"
                aria-label="Match history and stats"
                onClick={onOpenProfile}
                className={cx(
                  "flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white/80 transition hover:bg-white/[0.08] hover:text-white",
                  FOCUS_RING
                )}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5M12 7v5l3 2" />
                </svg>
              </button>
            )}
            <button
              type="button"
              aria-label={`Friends${pendingFriendRequests > 0 ? `, ${pendingFriendRequests} new` : ""}`}
              onClick={() => onOpenFriends(authUser ? "friends" : "leaderboard")}
              className={cx(
                "relative flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white/80 transition hover:bg-white/[0.08] hover:text-white",
                FOCUS_RING
              )}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <circle cx="9" cy="8" r="3.5" />
                <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
              </svg>
              {pendingFriendRequests > 0 && (
                <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#070B0A] bg-[#FF4D67] px-1 font-mono text-[10px] font-bold text-white">
                  {pendingFriendRequests}
                </span>
              )}
            </button>
          </nav>
        </header>

        <div className="lg:mt-12 lg:grid lg:grid-cols-[1fr_420px] lg:items-center lg:gap-16">
          <div className="mt-4 lg:mt-0 space-y-3.5">
            <div className="flex flex-wrap items-center justify-center gap-1.5 lg:justify-start">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2EE59D]/30 bg-[#2EE59D]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#7BFFC8]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#2EE59D] animate-pulse" />
                <span>{Math.max(1, onlinePlayers)} online</span>
              </span>
              {authUser && (() => {
                const rank = getPlayerRank(authUser);
                return (
                  <span
                    className={cx(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold sm:hidden",
                      rank.badgeClass
                    )}
                  >
                    {rank.icon} {rank.label}
                  </span>
                );
              })()}
              {onOpenRules && (
                <button
                  type="button"
                  onClick={onOpenRules}
                  className={cx(
                    "inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-bold text-white/75 transition hover:bg-white/[0.08] hover:text-white",
                    FOCUS_RING
                  )}
                >
                  <span>❓</span>
                  <span>Rules</span>
                </button>
              )}
              {onOpenFeedback && (
                <button
                  type="button"
                  onClick={onOpenFeedback}
                  className={cx(
                    "inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-bold text-white/75 transition hover:bg-white/[0.08] hover:text-white",
                    FOCUS_RING
                  )}
                >
                  <span>💬</span>
                  <span>Feedback</span>
                </button>
              )}
              {authUser?.isAdmin && (
                <Link
                  href="/admin"
                  className={cx(
                    "inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-sky-200 transition hover:bg-sky-500/25",
                    FOCUS_RING
                  )}
                >
                  <span>🛡️</span>
                  <span>Admin</span>
                </Link>
              )}
            </div>

            <HeroBrand />

            {/* Daily 60s Word Sprint Card */}
            {onOpenDaily && (
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  onOpenDaily();
                }}
                className={cx(
                  GLASS_CARD,
                  "flex w-full items-center justify-between gap-3 border-[#2EE59D]/30 bg-gradient-to-r from-[#2EE59D]/[0.11] via-white/[0.04] to-amber-400/[0.08] px-4 py-3 text-left transition hover:border-[#2EE59D]/60 active:scale-[0.99]",
                  FOCUS_RING
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-[#7BFFC8]">
                      🎯 Daily 60s Word Sprint
                    </span>
                    {(authUser?.dailyStreak || 0) > 0 && (
                      <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-black text-amber-200">
                        🔥 {authUser?.dailyStreak}d
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-white/65">
                    {dailyCompletedToday
                      ? "Completed today ✓ • View rank or practice"
                      : dailySeedWord
                      ? `Today's seed: ${dailySeedWord.toUpperCase()} • Global daily board`
                      : "Same word for everyone • Play your 60s run!"}
                  </p>
                </div>
                <span className="shrink-0 rounded-xl bg-[#2EE59D] px-3 py-1.5 text-xs font-black text-[#04140D]">
                  {dailyCompletedToday ? "Board" : "Play →"}
                </span>
              </button>
            )}
          </div>

          <section className="mt-6 lg:mt-0">
            {(!isConnected || errorMessage) && (
              <div
                role="alert"
                className="mb-3 rounded-2xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 px-3.5 py-2.5 text-center text-xs font-semibold text-[#FFB3BE]"
              >
                {errorMessage || "Connecting to game server…"}
              </div>
            )}

            <div
              role="tablist"
              aria-label="Game mode"
              className="grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-black/40 p-1"
            >
              {TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={mode === t.id}
                  aria-controls="mode-panel"
                  type="button"
                  onClick={() => {
                    if (quickMatchSearching && t.id !== "quick") {
                      onCancelQuickMatch?.();
                    }
                    setMode(t.id);
                    setJoinError("");
                  }}
                  className={cx(
                    "relative h-10 whitespace-nowrap rounded-xl text-[12px] font-bold transition",
                    mode === t.id
                      ? "bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                      : "text-white/50 hover:text-white",
                    FOCUS_RING
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div
              id="mode-panel"
              role="tabpanel"
              aria-labelledby={`tab-${mode}`}
              className={cx(GLASS_CARD, "mt-3 flex min-h-[268px] flex-col p-4 pb-5")}
            >
              {mode === "quick" && (
                <div
                  key="panel-quick"
                  className="flex flex-1 flex-col justify-between animate-tile-snap"
                >
                  {quickMatchSearching ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-2 text-center">
                      <div className="relative flex h-16 w-16 items-center justify-center">
                        <span className="absolute inset-0 rounded-2xl bg-[#2EE59D]/30 animate-ping" />
                        <WordTile ch="⚡" lit className="relative !h-14 !w-14 !text-2xl" />
                      </div>
                      <h3 className="mt-3 text-base font-extrabold text-white">
                        Finding an online opponent…
                      </h3>
                      <p className="mt-1 font-mono text-xs font-bold text-[#7BFFC8]">
                        00:{String(searchElapsedSec % 60).padStart(2, "0")} • 1v1 • 3m • 11s/turn
                      </p>

                      {searchElapsedSec >= 8 && (
                        <div className="mt-3 w-full rounded-2xl border border-amber-300/25 bg-amber-300/[0.08] p-2.5 text-center animate-pop-in">
                          <p className="text-[11px] font-medium text-amber-100/90">
                            No opponent queued right now — want to play a Bot instead?
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              unlockAudio();
                              onCancelQuickMatch?.();
                              onCreateBotRoom(resolvedPlayerName, 180, botDifficulty);
                            }}
                            className="mt-2 w-full rounded-xl bg-amber-400 py-2 text-xs font-black text-black transition active:scale-95 hover:bg-amber-300"
                          >
                            Play vs Bot instead 🤖
                          </button>
                        </div>
                      )}

                      <div className="mt-4 w-full">
                        <TactileButton
                          variant="ghost"
                          onClick={() => onCancelQuickMatch?.()}
                        >
                          Cancel Search
                        </TactileButton>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-3.5 text-center">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#2EE59D]/35 bg-[#2EE59D]/15 text-2xl shadow-[0_0_24px_rgba(46,229,157,0.2)]">
                          ⚡
                        </div>
                        <div>
                          <h3 className="text-base font-extrabold text-white">
                            Random 1v1 Quick Match
                          </h3>
                          <p className="mt-1 text-xs text-white/60">
                            Pair up in seconds with any online player — no room code needed!
                          </p>
                        </div>

                        {quickMatchWaitingCount > 0 ? (
                          <div className="flex items-center justify-center gap-2 rounded-xl border border-[#2EE59D]/40 bg-[#2EE59D]/15 px-3 py-2 text-xs font-bold text-[#7BFFC8] animate-pulse">
                            <span className="h-2 w-2 rounded-full bg-[#2EE59D]" />
                            <span>
                              {quickMatchWaitingCount}{" "}
                              {quickMatchWaitingCount === 1 ? "player waiting" : "players waiting"} — tap to match!
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold text-white/70">
                            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1">
                              ⏱ 3 Min
                            </span>
                            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1">
                              ⚡ 11s Turn
                            </span>
                            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1">
                              🚀 +4 Speed Bonus
                            </span>
                          </div>
                        )}
                      </div>

                      <TactileButton
                        disabled={!isConnected}
                        onClick={() => {
                          unlockAudio();
                          onJoinQuickMatch?.(resolvedPlayerName);
                        }}
                        className="mt-4"
                      >
                        <span>⚡</span>
                        <span>Find 1v1 Match</span>
                      </TactileButton>
                    </>
                  )}
                </div>
              )}

              {mode === "solo" && (
                <form
                  key="panel-solo"
                  onSubmit={handleStartBot}
                  className="flex flex-1 flex-col justify-between animate-tile-snap"
                >
                  <div className="space-y-4">
                    <Chips
                      label="Bot difficulty"
                      options={BOT_DIFFICULTY_OPTIONS}
                      value={botDifficulty}
                      onChange={setBotDifficulty}
                    />
                    <Chips
                      label="Match duration"
                      options={DURATION_OPTIONS}
                      value={matchDuration}
                      onChange={setMatchDuration}
                      mono
                    />
                    <p className="rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-center text-[11px] font-medium text-white/65">
                      {botDifficulty === "easy" ? (
                        <>🤖 <strong className="text-[#7BFFC8]">WordBot Chill</strong> • Short 3–5 letter words, relaxed pace</>
                      ) : botDifficulty === "hard" ? (
                        <>⚡ <strong className="text-amber-300">WordBot Pro</strong> • Fast 6–9 letter combos, tricky endings</>
                      ) : botDifficulty === "insane" ? (
                        <>🔥 <strong className="text-rose-300">WordBot Titan</strong> • 8–14 letter bombs, lightning speed &amp; trap endings</>
                      ) : (
                        <>🤖 <strong className="text-[#7BFFC8]">WordBot Smart</strong> • Balanced 4–7 letter challenge</>
                      )}
                    </p>
                  </div>
                  <TactileButton type="submit" disabled={!isConnected} className="mt-4">
                    Play Solo vs Bot
                  </TactileButton>
                </form>
              )}

              {mode === "create" && (
                <form
                  key="panel-create"
                  onSubmit={handleCreate}
                  className="flex flex-1 flex-col justify-between animate-tile-snap"
                >
                  <div className="space-y-4">
                    <Chips
                      label="Room size"
                      options={PLAYER_COUNT_OPTIONS}
                      value={maxPlayers}
                      onChange={setMaxPlayers}
                      mono
                    />
                    <Chips
                      label="Match duration"
                      options={DURATION_OPTIONS}
                      value={matchDuration}
                      onChange={setMatchDuration}
                      mono
                    />
                    <p className="rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-center text-[11px] font-medium text-white/65">
                      {maxPlayers === 2 ? (
                        <>⚔️ Classic <strong className="text-[#7BFFC8]">1v1 Duel</strong> • You can add a Bot inside too!</>
                      ) : maxPlayers === 3 ? (
                        <>🎲 <strong className="text-[#7BFFC8]">3-Player Trio</strong> • Play with 2 friends or add a Bot</>
                      ) : (
                        <>🔥 <strong className="text-[#7BFFC8]">4-Player Squad</strong> • Ludo-style turn rotation</>
                      )}
                    </p>
                  </div>
                  <TactileButton type="submit" disabled={!isConnected} className="mt-4">
                    Create Private Room
                  </TactileButton>
                </form>
              )}

              {mode === "join" && (
                <form
                  key="panel-join"
                  onSubmit={handleJoin}
                  noValidate
                  className="flex flex-1 flex-col justify-between animate-tile-snap"
                >
                  <div>
                    <label
                      htmlFor="room-code"
                      className="mb-3 block text-center text-[13px] font-medium text-white/60"
                    >
                      Tap to enter 5-letter room code
                    </label>
                    <div className="relative mx-auto flex max-w-[310px] justify-center gap-2 py-1">
                      {Array.from({ length: 5 }, (_, idx) => {
                        const char = roomCodeInput[idx] || "";
                        const isActiveSlot = idx === Math.min(roomCodeInput.length, 4) && roomCodeInput.length < 5;
                        return char ? (
                          <WordTile
                            key={`slot-${idx}-${char}`}
                            ch={char}
                            lit={roomCodeInput.length === 5}
                            className="animate-tile-snap !h-[62px] !w-[52px] !text-[32px] font-mono"
                          />
                        ) : (
                          <span
                            key={`empty-${idx}`}
                            aria-hidden="true"
                            className={cx(
                              "flex h-[62px] w-[52px] items-center justify-center rounded-[9px] border-2 border-dashed font-mono text-xl font-bold transition",
                              joinError
                                ? "border-[#FF4D67]/60 bg-[#FF4D67]/10 text-[#FF8A9B]"
                                : isActiveSlot
                                ? "border-[#2EE59D]/80 bg-[#2EE59D]/[0.08] text-[#7BFFC8] animate-pulse"
                                : "border-white/15 bg-black/40 text-white/20"
                            )}
                          >
                            {"TIGER"[idx]}
                          </span>
                        );
                      })}
                      <input
                        id="room-code"
                        value={roomCodeInput}
                        onChange={(e) => {
                          setRoomCodeInput(
                            e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5)
                          );
                          setJoinError("");
                        }}
                        maxLength={5}
                        autoComplete="off"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-invalid={Boolean(joinError)}
                        aria-describedby="code-msg"
                        className="absolute inset-0 h-full w-full cursor-text opacity-0"
                      />
                    </div>
                    <p
                      id="code-msg"
                      role="alert"
                      className="mt-3 min-h-[20px] text-center text-[13px] text-[#FF8A9B]"
                    >
                      {joinError}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <TactileButton type="submit" disabled={!isConnected}>
                      Join Room
                    </TactileButton>
                    {onSpectateRoom && (
                      <TactileButton
                        variant="ghost"
                        disabled={!isConnected}
                        onClick={() => {
                          unlockAudio();
                          if (roomCodeInput.length < 5) {
                            setJoinError(`Enter all 5 characters. ${5 - roomCodeInput.length} to go.`);
                            return;
                          }
                          setJoinError("");
                          onSpectateRoom(roomCodeInput.trim().toUpperCase());
                        }}
                      >
                        <span>👀</span>
                        <span>Spectate Match</span>
                      </TactileButton>
                    )}
                  </div>
                </form>
              )}
            </div>

            {/* Live Matches to Spectate (Solo vs Bot & PvP) */}
            {onSpectateRoom && (
              <div className={cx(GLASS_CARD, "mt-3 p-3.5")}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={cx(
                        "h-2 w-2 rounded-full",
                        liveMatches.length > 0 ? "bg-[#FF4D67] animate-ping" : "bg-white/25"
                      )}
                    />
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-white/85">
                      Live Matches
                    </h2>
                    <span className="rounded-full border border-white/10 bg-black/40 px-2 py-0.5 font-mono text-[10px] font-bold text-[#7BFFC8]">
                      {liveMatches.length}
                    </span>
                  </div>
                  {onRefreshLiveMatches && (
                    <button
                      type="button"
                      onClick={() => onRefreshLiveMatches()}
                      aria-label="Refresh live matches"
                      className={cx(
                        "rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-bold text-white/65 transition hover:bg-white/[0.08] hover:text-white",
                        FOCUS_RING
                      )}
                    >
                      ↻ Refresh
                    </button>
                  )}
                </div>

                {liveMatches.length === 0 ? (
                  <p className="mt-2 text-center text-[11px] text-white/45">
                    No matches playing right now — start one or watch a friend when they play!
                  </p>
                ) : (
                  <ul className="mt-2.5 space-y-2 max-h-[210px] overflow-y-auto pr-0.5">
                    {liveMatches.map((m) => {
                      const remainingSec = m.matchEndsAt
                        ? Math.max(0, Math.ceil((m.matchEndsAt - Date.now()) / 1000))
                        : m.matchDurationSeconds;
                      const mins = Math.floor(remainingSec / 60);
                      const secs = remainingSec % 60;
                      const timeStr = `${mins}:${String(secs).padStart(2, "0")}`;
                      const title =
                        m.players.length <= 2
                          ? `${m.players[0]?.name || "Player"} vs ${m.players[1]?.name || "Opponent"}`
                          : `${m.players[0]?.name || "Player"} + ${m.players.length - 1} others`;
                      const scoreSummary = m.players.map((p) => p.score).join("–");

                      return (
                        <li
                          key={m.roomCode}
                          className="flex items-center justify-between gap-2.5 rounded-2xl border border-white/10 bg-black/35 px-3 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <div className="flex -space-x-2 shrink-0">
                              {m.players.slice(0, 2).map((p) => (
                                <UserAvatar
                                  key={p.id}
                                  name={p.name}
                                  avatarColor={p.avatarColor}
                                  avatarEmoji={p.isBot ? "🤖" : p.avatarEmoji}
                                  avatarImage={p.avatarUrl}
                                  size="xs"
                                  className="ring-2 ring-[#070B0A]"
                                />
                              ))}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-white">{title}</p>
                              <p className="truncate text-[10px] text-white/55">
                                <span className="font-mono font-bold text-[#7BFFC8]">
                                  {scoreSummary}
                                </span>
                                {" • "}
                                {m.wordCount}w
                                {" • "}
                                <span className="font-mono">{timeStr}</span>
                                {m.spectatorCount > 0 && (
                                  <>
                                    {" • "}
                                    <span>👀 {m.spectatorCount}</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!isConnected}
                            onClick={() => {
                              unlockAudio();
                              onSpectateRoom(m.roomCode);
                            }}
                            className={cx(
                              "shrink-0 rounded-xl border border-[#2EE59D]/40 bg-[#2EE59D]/15 px-3 py-1.5 text-[11px] font-black text-[#7BFFC8] transition hover:bg-[#2EE59D]/25 active:scale-95 disabled:opacity-40",
                              FOCUS_RING
                            )}
                          >
                            Watch 👀
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {installPrompt && (
              <div className="mt-3">
                <TactileButton variant="ghost" onClick={() => void handleInstallApp()}>
                  <span>📲</span>
                  <span>Install App for Full-Screen Play</span>
                </TactileButton>
              </div>
            )}
          </section>
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-white/10 pt-4 text-[11px] text-white/45">
          <span>Built by Gautam Dev Grover</span>
          {onOpenRules && (
            <button
              type="button"
              onClick={onOpenRules}
              className="font-semibold text-white/65 hover:text-[#7BFFC8]"
            >
              ❓ Rules
            </button>
          )}
          {onOpenFeedback && (
            <button
              type="button"
              onClick={onOpenFeedback}
              className="font-semibold text-white/65 hover:text-[#7BFFC8]"
            >
              💬 Feedback
            </button>
          )}
          {onOpenPrivacy && (
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="font-semibold text-white/65 hover:text-[#7BFFC8]"
            >
              🛡️ Privacy
            </button>
          )}
        </footer>
      </main>
      <Toast text={toast} />
    </ArcadeBackdrop>
  );
}

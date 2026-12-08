"use client";

import { useState, useEffect } from "react";
import { unlockAudio } from "../lib/sound";
import type {
  BotDifficulty,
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
  onStartGame: () => void;
  onLeaveRoom: () => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
  onOpenFriends: (tab?: "friends" | "requests" | "search" | "leaderboard") => void;
}

const DURATION_OPTIONS: { seconds: MatchDurationSeconds; label: string; tag: string }[] = [
  { seconds: 180, label: "3 Min", tag: "Quick" },
  { seconds: 300, label: "5 Min", tag: "Classic" },
  { seconds: 600, label: "10 Min", tag: "Long" },
];

const PLAYER_COUNT_OPTIONS: { count: MaxPlayersOption; label: string; tag: string }[] = [
  { count: 2, label: "2 Players", tag: "1v1" },
  { count: 3, label: "3 Players", tag: "Trio" },
  { count: 4, label: "4 Players", tag: "Squad" },
];

const BOT_DIFFICULTY_OPTIONS: { value: BotDifficulty; label: string; tag: string }[] = [
  { value: "easy", label: "Easy", tag: "Chill" },
  { value: "medium", label: "Medium", tag: "Smart" },
  { value: "hard", label: "Hard", tag: "Pro" },
];

const SEAT_BADGE_CLASSES = [
  "bg-emerald-800",
  "bg-sky-700",
  "bg-violet-700",
  "bg-amber-600",
];

export function Lobby({
  roomState,
  currentPlayer,
  isConnected,
  errorMessage,
  authUser,
  pendingFriendRequests = 0,
  onCreateRoom,
  onCreateBotRoom,
  onUpdateDuration,
  onUpdateMaxPlayers,
  onAddBot,
  onRemoveBot,
  onJoinRoom,
  onStartGame,
  onLeaveRoom,
  onOpenAuth,
  onOpenProfile,
  onOpenFriends,
}: LobbyProps) {
  const [playerName, setPlayerName] = useState("");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [matchDuration, setMatchDuration] = useState<MatchDurationSeconds>(300);
  const [maxPlayers, setMaxPlayers] = useState<MaxPlayersOption>(2);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("medium");
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<"bot" | "create" | "join">("create");
  const [installPrompt, setInstallPrompt] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null
  >(null);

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
      setRoomCodeInput(code.toUpperCase());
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

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  const handleNameChange = (val: string) => {
    setPlayerName(val);
    localStorage.setItem("word_antakshari_name", val);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!playerName.trim()) return;
    onCreateRoom(playerName.trim(), matchDuration, maxPlayers);
  };

  const handleStartBot = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!playerName.trim()) return;
    onCreateBotRoom(playerName.trim(), matchDuration, botDifficulty);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!playerName.trim() || !roomCodeInput.trim()) return;
    onJoinRoom(roomCodeInput.trim().toUpperCase(), playerName.trim());
  };

  const handleCopyLink = async () => {
    if (!roomState) return;
    const shareUrl = `${window.location.origin}/?room=${roomState.roomCode}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: "Word Antakshari",
          text: `Join my Word Antakshari game! Room code: ${roomState.roomCode}`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share failed, fallback to copy
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard fallback
    }
  };

  // Waiting Room View
  if (roomState && roomState.status === "waiting") {
    const isHost = currentPlayer?.id === roomState.hostId;
    const roomMaxPlayers = roomState.maxPlayers || 2;
    const canStart = roomState.players.length >= 2;
    const emptySlots = Math.max(0, roomMaxPlayers - roomState.players.length);
    const durationMinutes = Math.round((roomState.matchDurationSeconds || 300) / 60);

    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 py-8">
        <header className="text-center">
          <p className="text-xs font-bold tracking-widest text-emerald-800 uppercase">
            Word Antakshari • Room Lobby
          </p>
          <h1 className="mt-2 text-3xl font-extrabold text-emerald-950">Room Code</h1>
          <div className="mt-3 inline-flex items-center justify-center gap-1 rounded-2xl border-2 border-emerald-800/30 bg-white px-6 py-3 shadow-sm">
            <span className="font-mono text-3xl font-black tracking-wider text-emerald-900">
              {roomState.roomCode}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              onClick={handleCopyLink}
              type="button"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition active:scale-95"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
                />
              </svg>
              {copied ? "Link Copied!" : "Share Link"}
            </button>

            {authUser && (
              <button
                onClick={() => onOpenFriends("friends")}
                type="button"
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-800/30 bg-white px-3.5 py-2 text-xs font-bold text-emerald-900 shadow-sm transition active:scale-95 hover:bg-emerald-50"
              >
                <span>👋</span>
                <span>Invite Friend</span>
              </button>
            )}
          </div>
        </header>

        {/* Players & Match Settings */}
        <section className="my-auto space-y-3.5 py-3">
          {errorMessage && (
            <div className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700 border border-red-200">
              {errorMessage}
            </div>
          )}

          <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold tracking-wider text-emerald-900/70 uppercase">
                Players ({roomState.players.length} / {roomMaxPlayers})
              </h2>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                {roomMaxPlayers}P Mode
              </span>
            </div>

            {isHost && (
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {PLAYER_COUNT_OPTIONS.map((opt) => {
                  const active = roomMaxPlayers === opt.count;
                  const disabled = opt.count < roomState.players.length;
                  return (
                    <button
                      key={opt.count}
                      type="button"
                      disabled={disabled}
                      onClick={() => onUpdateMaxPlayers(opt.count)}
                      className={`rounded-xl border py-1.5 text-xs font-bold transition disabled:opacity-40 ${
                        active
                          ? "border-emerald-700 bg-emerald-800 text-white shadow-xs"
                          : "border-emerald-900/15 bg-emerald-50/40 text-emerald-900 hover:bg-emerald-100/60"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="mt-3 space-y-2">
              {roomState.players.map((p, idx) => {
                const isRoomHost = p.id === roomState.hostId;
                const badgeClass = SEAT_BADGE_CLASSES[idx % SEAT_BADGE_CLASSES.length];
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3.5 py-2 border border-emerald-200"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${badgeClass} text-xs font-bold text-white`}
                      >
                        P{idx + 1}
                      </span>
                      <div className="flex items-center min-w-0">
                        <span className="font-semibold text-emerald-950 truncate">
                          {p.name}
                        </span>
                        {p.id === currentPlayer?.id && (
                          <span className="ml-1.5 shrink-0 text-xs font-medium text-emerald-700">
                            (You)
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="rounded-full bg-emerald-200/80 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                        {isRoomHost ? "Host" : p.isBot ? "Bot" : "Ready"}
                      </span>
                      {isHost && p.isBot && (
                        <button
                          type="button"
                          onClick={() => onRemoveBot(p.id)}
                          aria-label={`Remove ${p.name}`}
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-100 text-xs font-black text-rose-700 transition active:scale-90 hover:bg-rose-200"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {Array.from({ length: emptySlots }).map((_, emptyIdx) => {
                const seatNum = roomState.players.length + emptyIdx + 1;
                return (
                  <div
                    key={`empty-${seatNum}`}
                    className="flex items-center justify-between rounded-xl border border-dashed border-emerald-800/30 bg-emerald-50/40 px-3.5 py-2.5 text-emerald-900/60"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 animate-pulse items-center justify-center rounded-full border border-emerald-700/30 bg-white text-xs font-bold">
                        P{seatNum}
                      </span>
                      <span className="text-xs font-medium">
                        Waiting for player {seatNum} to join...
                      </span>
                    </div>
                  </div>
                );
              })}

              {isHost && emptySlots > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-800/15 bg-emerald-50/70 px-3 py-2">
                  <div className="flex items-center gap-1">
                    {BOT_DIFFICULTY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setBotDifficulty(opt.value)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                          botDifficulty === opt.value
                            ? "bg-emerald-800 text-white"
                            : "bg-white text-emerald-900/75 border border-emerald-900/15 hover:bg-emerald-100"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddBot(botDifficulty)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition active:scale-95 hover:bg-emerald-900"
                  >
                    <span>🤖</span>
                    <span>+ Add Bot</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Match Duration Box */}
          <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider text-emerald-900/70 uppercase">
                Match Duration
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                ⏱ {durationMinutes} Minutes
              </span>
            </div>

            {isHost && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {DURATION_OPTIONS.map((opt) => {
                  const active = roomState.matchDurationSeconds === opt.seconds;
                  return (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => onUpdateDuration(opt.seconds)}
                      className={`rounded-xl border py-2 text-xs font-bold transition ${
                        active
                          ? "border-emerald-700 bg-emerald-800 text-white shadow-xs"
                          : "border-emerald-900/15 bg-emerald-50/40 text-emerald-900 hover:bg-emerald-100/60"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-amber-50 p-3 border border-amber-200 text-xs text-amber-900 leading-relaxed">
            💡 <strong>Game rules</strong>: {durationMinutes}-minute match •{" "}
            {roomState.turnDurationSeconds}s per turn.{" "}
            {roomState.players.some((p) => p.isBot) ? (
              <>
                <strong>5s Speed Bonus is off</strong> because a Bot is in this room!
              </>
            ) : (
              <>
                Submit within <strong>5s</strong> for <strong>+4 Speed Bonus</strong>! Stay on the
                game screen (2 app switches = forfeit).
              </>
            )}
          </div>
        </section>

        {/* Footer Actions */}
        <footer className="space-y-3">
          {canStart ? (
            isHost ? (
              <button
                onClick={() => {
                  unlockAudio();
                  onStartGame();
                }}
                type="button"
                className="w-full rounded-2xl bg-emerald-800 py-4 text-center text-lg font-bold text-white shadow-md transition active:scale-98 hover:bg-emerald-900"
              >
                {roomState.players.length < roomMaxPlayers
                  ? `Start Match (${roomState.players.length}/${roomMaxPlayers} Joined) 🚀`
                  : `Start ${durationMinutes}-Min Match 🚀`}
              </button>
            ) : (
              <div className="rounded-xl bg-emerald-100 py-3 text-center text-sm font-semibold text-emerald-900">
                Waiting for host to start the {durationMinutes}-min match...
              </div>
            )
          ) : (
            <div className="rounded-xl bg-emerald-50 py-3 text-center text-xs font-semibold text-emerald-900/80">
              Share the room code or link above so friends can join!
            </div>
          )}

          <button
            onClick={onLeaveRoom}
            type="button"
            className="w-full rounded-xl py-2.5 text-xs font-semibold text-emerald-950/60 hover:text-emerald-950"
          >
            ← Leave Room
          </button>
        </footer>
      </main>
    );
  }

  // Lobby Home Screen
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 py-6">
      {/* Top Account & Social Bar */}
      <div className="mb-4 flex items-center justify-between gap-2">
        {authUser ? (
          <button
            type="button"
            onClick={onOpenProfile}
            className="flex items-center gap-2 rounded-full border border-emerald-900/20 bg-white px-3 py-1.5 text-xs font-bold text-emerald-950 shadow-xs transition active:scale-95"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-700 text-[10px] font-black text-white">
              {authUser.displayName.slice(0, 1).toUpperCase()}
            </span>
            <span className="truncate max-w-[110px]">@{authUser.username}</span>
            <span className="rounded bg-emerald-100 px-1.5 py-0.2 text-[10px] text-emerald-800">
              {authUser.wins}W
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-900 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition active:scale-95 hover:bg-emerald-800"
          >
            <span>🔐</span>
            <span>Sign In / Save Stats</span>
          </button>
        )}

        <div className="flex items-center gap-1.5">
          {authUser && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="rounded-full border border-emerald-900/15 bg-white px-2.5 py-1.5 text-xs font-bold text-emerald-900 shadow-xs transition active:scale-95"
            >
              📊 History
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenFriends(authUser ? "friends" : "leaderboard")}
            className="relative rounded-full border border-emerald-900/15 bg-white px-2.5 py-1.5 text-xs font-bold text-emerald-900 shadow-xs transition active:scale-95"
          >
            {authUser ? "👥 Friends" : "🏆 Ranks"}
            {pendingFriendRequests > 0 && (
              <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white">
                {pendingFriendRequests}
              </span>
            )}
          </button>
        </div>
      </div>

      <header>
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100/80 px-3 py-1 text-xs font-bold tracking-widest text-emerald-900 uppercase">
          <span className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse"></span>
          1–4 Players • Solo vs Bot & Online
        </div>
        <h1 className="mt-3 text-4xl font-black text-emerald-950 sm:text-5xl leading-tight">
          Word<br />Antakshari
        </h1>
        <p className="mt-2 text-sm text-emerald-950/80 leading-relaxed">
          The classic word chain game. Score more points before the match clock runs out!
        </p>
      </header>

      <div className="my-auto space-y-4 py-4">
        {errorMessage && (
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700 border border-red-200">
            {errorMessage}
          </div>
        )}

        {/* Authenticated Player Identity Card */}
        {authUser ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-900/15 bg-white px-4 py-3 shadow-sm">
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-wider text-emerald-800/70 uppercase">
                Signed In Player
              </p>
              <p className="truncate text-base font-black text-emerald-950">
                {authUser.displayName}{" "}
                <span className="text-xs font-bold text-emerald-700">
                  (@{authUser.username})
                </span>
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-mono text-xs font-black text-emerald-900">
                {authUser.wins}W • {authUser.losses}L
              </p>
              <p className="text-[10px] font-semibold text-amber-700">
                🔥 {authUser.bestStreak} best streak
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
            <label htmlFor="playerName" className="block text-xs font-bold text-emerald-900 uppercase">
              Your Name / Nickname
            </label>
            <input
              id="playerName"
              type="text"
              required
              maxLength={18}
              placeholder="e.g. Alex"
              value={playerName}
              onChange={(e) => handleNameChange(e.target.value)}
              className="mt-2 w-full rounded-xl border border-emerald-900/20 bg-emerald-50/30 px-3.5 py-3 text-base font-semibold text-emerald-950 placeholder:text-emerald-950/40 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>
        )}

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-emerald-950/5 p-1">
          <button
            type="button"
            onClick={() => setMode("bot")}
            className={`rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${
              mode === "bot"
                ? "bg-white text-emerald-950 shadow-sm"
                : "text-emerald-950/60 hover:text-emerald-950"
            }`}
          >
            Solo vs Bot 🤖
          </button>
          <button
            type="button"
            onClick={() => setMode("create")}
            className={`rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${
              mode === "create"
                ? "bg-white text-emerald-950 shadow-sm"
                : "text-emerald-950/60 hover:text-emerald-950"
            }`}
          >
            Create Room
          </button>
          <button
            type="button"
            onClick={() => setMode("join")}
            className={`rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${
              mode === "join"
                ? "bg-white text-emerald-950 shadow-sm"
                : "text-emerald-950/60 hover:text-emerald-950"
            }`}
          >
            Join Room
          </button>
        </div>

        {mode === "bot" ? (
          <form onSubmit={handleStartBot} className="space-y-3.5">
            {/* Bot Difficulty Selection */}
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
              <span className="block text-xs font-bold text-emerald-900 uppercase">
                Bot Difficulty (WordBot 🤖)
              </span>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {BOT_DIFFICULTY_OPTIONS.map((opt) => {
                  const selected = botDifficulty === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setBotDifficulty(opt.value)}
                      className={`flex flex-col items-center rounded-xl border py-2 transition ${
                        selected
                          ? "border-emerald-700 bg-emerald-800 text-white shadow-sm"
                          : "border-emerald-900/15 bg-emerald-50/30 text-emerald-950 hover:bg-emerald-50"
                      }`}
                    >
                      <span className="text-sm font-black">{opt.label}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          selected ? "text-emerald-100" : "text-emerald-900/60"
                        }`}
                      >
                        {opt.tag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Match Time Selection */}
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
              <span className="block text-xs font-bold text-emerald-900 uppercase">
                Select Match Time (30s / turn)
              </span>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {DURATION_OPTIONS.map((opt) => {
                  const selected = matchDuration === opt.seconds;
                  return (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => setMatchDuration(opt.seconds)}
                      className={`flex flex-col items-center rounded-xl border py-2.5 transition ${
                        selected
                          ? "border-emerald-700 bg-emerald-800 text-white shadow-sm"
                          : "border-emerald-900/15 bg-emerald-50/30 text-emerald-950 hover:bg-emerald-50"
                      }`}
                    >
                      <span className="text-sm font-black">{opt.label}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          selected ? "text-emerald-100" : "text-emerald-900/60"
                        }`}
                      >
                        {opt.tag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={!playerName.trim() || !isConnected}
              className="w-full rounded-2xl bg-emerald-800 py-4 text-center text-lg font-bold text-white shadow-md transition active:scale-98 disabled:opacity-50 hover:bg-emerald-900"
            >
              Play Solo vs Bot 🤖
            </button>
            <p className="text-center text-xs text-emerald-900/60">
              Instant 1-player match against WordBot — watch it type live!
            </p>
          </form>
        ) : mode === "create" ? (
          <form onSubmit={handleCreate} className="space-y-3.5">
            {/* Players Selection (2P / 3P / 4P like Ludo) */}
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
              <span className="block text-xs font-bold text-emerald-900 uppercase">
                Players in Room
              </span>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {PLAYER_COUNT_OPTIONS.map((opt) => {
                  const selected = maxPlayers === opt.count;
                  return (
                    <button
                      key={opt.count}
                      type="button"
                      onClick={() => setMaxPlayers(opt.count)}
                      className={`flex flex-col items-center rounded-xl border py-2 transition ${
                        selected
                          ? "border-emerald-700 bg-emerald-800 text-white shadow-sm"
                          : "border-emerald-900/15 bg-emerald-50/30 text-emerald-950 hover:bg-emerald-50"
                      }`}
                    >
                      <span className="text-sm font-black">{opt.label}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          selected ? "text-emerald-100" : "text-emerald-900/60"
                        }`}
                      >
                        {opt.tag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Match Time Selection */}
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
              <span className="block text-xs font-bold text-emerald-900 uppercase">
                Select Match Time (30s / turn)
              </span>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {DURATION_OPTIONS.map((opt) => {
                  const selected = matchDuration === opt.seconds;
                  return (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => setMatchDuration(opt.seconds)}
                      className={`flex flex-col items-center rounded-xl border py-2.5 transition ${
                        selected
                          ? "border-emerald-700 bg-emerald-800 text-white shadow-sm"
                          : "border-emerald-900/15 bg-emerald-50/30 text-emerald-950 hover:bg-emerald-50"
                      }`}
                    >
                      <span className="text-sm font-black">{opt.label}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          selected ? "text-emerald-100" : "text-emerald-900/60"
                        }`}
                      >
                        {opt.tag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={!playerName.trim() || !isConnected}
              className="w-full rounded-2xl bg-emerald-800 py-4 text-center text-lg font-bold text-white shadow-md transition active:scale-98 disabled:opacity-50 hover:bg-emerald-900"
            >
              Create New Room 🎮
            </button>
            <p className="text-center text-xs text-emerald-900/60">
              Creates a private room and generates a code/link to share with a friend.
            </p>
          </form>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4">
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 shadow-sm">
              <label htmlFor="roomCode" className="block text-xs font-bold text-emerald-900 uppercase">
                5-Letter Room Code
              </label>
              <input
                id="roomCode"
                type="text"
                required
                maxLength={5}
                placeholder="e.g. TIGER"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck="false"
                className="mt-2 w-full text-center tracking-widest font-mono rounded-xl border border-emerald-900/20 bg-emerald-50/30 px-3.5 py-3 text-2xl font-black text-emerald-950 placeholder:text-emerald-950/30 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!playerName.trim() || roomCodeInput.length < 5 || !isConnected}
              className="w-full rounded-2xl bg-emerald-800 py-4 text-center text-lg font-bold text-white shadow-md transition active:scale-98 disabled:opacity-50 hover:bg-emerald-900"
            >
              Join Room →
            </button>
          </form>
        )}
      </div>

      <footer className="mt-4 space-y-3">
        {installPrompt && (
          <button
            type="button"
            onClick={handleInstallApp}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-800/20 bg-emerald-100/80 py-2.5 text-xs font-bold text-emerald-950 shadow-xs transition active:scale-95 hover:bg-emerald-100"
          >
            <span>📲</span>
            <span>Install App for Full-Screen Play</span>
          </button>
        )}

        <div className="rounded-2xl border border-emerald-900/10 bg-white/70 p-4 text-center shadow-xs">
          <p className="text-xs text-emerald-950/60 font-medium">Example Chain:</p>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-sm font-semibold text-emerald-900">
            <span>Apple</span>
            <span className="text-emerald-500 font-bold">→</span>
            <span>Elephant</span>
            <span className="text-emerald-500 font-bold">→</span>
            <span>Tiger</span>
          </p>
        </div>
      </footer>
    </main>
  );
}

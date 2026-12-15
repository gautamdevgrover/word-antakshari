"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { UserAvatar } from "../../components/UserAvatar";
import { ArcadeBackdrop, FOCUS_RING, GLASS_CARD, cx } from "../../components/WordBrand";
import { useAuth } from "../../hooks/useAuth";
import { formatLastSeen, formatMatchDateTime } from "../../lib/timeFormat";
import type { LiveMatchSummary } from "../../types/game";

type AdminTab = "overview" | "feedback" | "dictionary" | "players" | "matches";

interface OverviewResponse {
  live: {
    onlinePlayers: number;
    liveMatchesCount: number;
    activeRooms: LiveMatchSummary[];
  };
  counts: {
    totalUsers: number;
    usersLast24h: number;
    usersLast7d: number;
    googleUsersCount: number;
    totalMatches: number;
    matchesLast24h: number;
    pendingFeedback: number;
    pendingMissingWords: number;
    customWordsCount: number;
    totalDictionaryWords: number;
    dailyParticipantsToday: number;
    dailySubmissionsTotal: number;
  };
  dailyChart: Array<{
    dateKey: string;
    label: string;
    signups: number;
    matches: number;
  }>;
  topDailyToday: Array<{
    rank: number;
    username: string;
    displayName: string;
    avatarColor: string;
    avatarEmoji?: string | null;
    avatarImage?: string | null;
    score: number;
    wordsCount: number;
    longestWord: string | null;
  }>;
}

interface AdminFeedbackItem {
  id: string;
  category: string;
  message: string;
  flaggedWord: string | null;
  inDictionary: boolean;
  rating: number | null;
  context: string | null;
  status: string;
  reviewedAt: string | null;
  createdAt: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarColor: string;
    avatarEmoji?: string | null;
    avatarImage?: string | null;
  } | null;
}

interface CustomWordItem {
  word: string;
  addedBy: string | null;
  createdAt: string;
}

interface AdminUserItem {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  hasGoogle: boolean;
  avatarColor: string;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  wins: number;
  losses: number;
  draws: number;
  matchesPlayed: number;
  totalScore: number;
  bestMatchScore: number;
  longestWord: string | null;
  currentStreak: number;
  bestStreak: number;
  dailyStreak: number;
  lastSeenAt: string;
  createdAt: string;
}

interface AdminMatchItem {
  id: string;
  roomCode: string;
  player1Name: string;
  player2Name: string;
  player1Score: number;
  player2Score: number;
  winnerName: string;
  totalWords: number;
  durationSeconds: number;
  endReason: string | null;
  createdAt: string;
  participants: Array<{
    playerName: string;
    score: number;
    wordsCount: number;
    isWinner: boolean;
    forfeited: boolean;
  }>;
}

const CATEGORY_BADGES: Record<string, string> = {
  bug: "border-rose-400/40 bg-rose-500/15 text-rose-200",
  missing_word: "border-amber-400/40 bg-amber-400/15 text-amber-200",
  idea: "border-sky-400/40 bg-sky-500/15 text-sky-200",
  general: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
};

const STATUS_BADGES: Record<string, string> = {
  pending: "border-amber-400/45 bg-amber-400/15 text-amber-200",
  approved: "border-emerald-400/45 bg-emerald-500/15 text-emerald-200",
  reviewed: "border-sky-400/45 bg-sky-500/15 text-sky-200",
  dismissed: "border-white/15 bg-white/[0.06] text-white/50",
};

export default function AdminDashboardPage() {
  const { user, authLoading } = useAuth();
  const [tab, setTab] = useState<AdminTab>("overview");

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [feedbackItems, setFeedbackItems] = useState<AdminFeedbackItem[]>([]);
  const [fbCategory, setFbCategory] = useState<string>("all");
  const [fbStatus, setFbStatus] = useState<string>("all");

  const [totalDictWords, setTotalDictWords] = useState(0);
  const [customWords, setCustomWords] = useState<CustomWordItem[]>([]);
  const [newWordInput, setNewWordInput] = useState("");
  const [dictMsg, setDictMsg] = useState<string | null>(null);

  const [players, setPlayers] = useState<AdminUserItem[]>([]);
  const [playerQuery, setPlayerQuery] = useState("");

  const [matches, setMatches] = useState<AdminMatchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const notify = (text: string) => {
    setToast(text);
    setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 2500);
  };

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/admin/overview", { credentials: "include", cache: "no-store" });
    if (!res.ok) throw new Error("Failed to load overview");
    setOverview((await res.json()) as OverviewResponse);
  }, []);

  const loadFeedback = useCallback(async (category = fbCategory, status = fbStatus) => {
    const qs = new URLSearchParams({ category, status, limit: "120" });
    const res = await fetch(`/api/admin/feedback?${qs.toString()}`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) throw new Error("Failed to load feedback");
    const data = (await res.json()) as { items: AdminFeedbackItem[] };
    setFeedbackItems(data.items || []);
  }, [fbCategory, fbStatus]);

  const loadDictionary = useCallback(async () => {
    const res = await fetch("/api/admin/dictionary", { credentials: "include", cache: "no-store" });
    if (!res.ok) throw new Error("Failed to load dictionary");
    const data = (await res.json()) as {
      totalDictionaryWords: number;
      customWords: CustomWordItem[];
    };
    setTotalDictWords(data.totalDictionaryWords || 0);
    setCustomWords(data.customWords || []);
  }, []);

  const loadPlayers = useCallback(async (q = playerQuery) => {
    const qs = new URLSearchParams({ q, limit: "80" });
    const res = await fetch(`/api/admin/users?${qs.toString()}`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) throw new Error("Failed to load players");
    const data = (await res.json()) as { users: AdminUserItem[] };
    setPlayers(data.users || []);
  }, [playerQuery]);

  const loadMatches = useCallback(async () => {
    const res = await fetch("/api/admin/matches?limit=50", {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) throw new Error("Failed to load matches");
    const data = (await res.json()) as { matches: AdminMatchItem[] };
    setMatches(data.matches || []);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user?.isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await Promise.all([
        loadOverview(),
        loadFeedback(),
        loadDictionary(),
        loadPlayers(),
        loadMatches(),
      ]);
    } catch {
      setErrorMsg("Could not refresh admin data.");
    } finally {
      setLoading(false);
    }
  }, [user?.isAdmin, loadOverview, loadFeedback, loadDictionary, loadPlayers, loadMatches]);

  useEffect(() => {
    if (user?.isAdmin) {
      void refreshAll();
    }
  }, [user?.isAdmin, refreshAll]);

  useEffect(() => {
    if (user?.isAdmin) {
      void loadFeedback(fbCategory, fbStatus);
    }
  }, [user?.isAdmin, fbCategory, fbStatus, loadFeedback]);

  useEffect(() => {
    if (!user?.isAdmin || tab !== "players") return;
    const timer = setTimeout(() => {
      void loadPlayers(playerQuery);
    }, 220);
    return () => clearTimeout(timer);
  }, [user?.isAdmin, tab, playerQuery, loadPlayers]);

  const handleFeedbackStatus = async (id: string, status: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        notify(`Marked as ${status}`);
        await Promise.all([loadFeedback(), loadOverview()]);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveWordFromFeedback = async (id: string, word: string | null) => {
    if (!word) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}/approve-word`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ word }),
      });
      const data = (await res.json().catch(() => ({}))) as { word?: string; error?: string };
      if (!res.ok) {
        notify(data.error || "Could not approve word.");
        return;
      }
      notify(`Added "${data.word?.toUpperCase()}" to live dictionary ✓`);
      await Promise.all([loadFeedback(), loadDictionary(), loadOverview()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteFeedback = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        notify("Feedback deleted");
        await Promise.all([loadFeedback(), loadOverview()]);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAddCustomWord = async (e: React.FormEvent) => {
    e.preventDefault();
    setDictMsg(null);
    const clean = newWordInput.trim().toLowerCase().replace(/[^a-z]/g, "");
    if (clean.length < 3) {
      setDictMsg("Enter at least 3 English letters.");
      return;
    }
    const res = await fetch("/api/admin/dictionary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ word: clean }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      word?: string;
      alreadyExisted?: boolean;
      error?: string;
    };
    if (!res.ok) {
      setDictMsg(data.error || "Could not add word.");
      return;
    }
    setNewWordInput("");
    setDictMsg(
      data.alreadyExisted
        ? `"${clean.toUpperCase()}" is already in the dictionary.`
        : `Added "${clean.toUpperCase()}" live to dictionary ✓`
    );
    await Promise.all([loadDictionary(), loadFeedback(), loadOverview()]);
  };

  const handleRemoveCustomWord = async (word: string) => {
    const res = await fetch(`/api/admin/dictionary/${encodeURIComponent(word)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      notify(`Removed "${word.toUpperCase()}"`);
      await Promise.all([loadDictionary(), loadOverview()]);
    }
  };

  if (authLoading) {
    return (
      <ArcadeBackdrop>
        <main className="flex min-h-dvh items-center justify-center px-4">
          <p className="text-sm font-bold text-[#7BFFC8] animate-pulse">Loading Admin Center…</p>
        </main>
      </ArcadeBackdrop>
    );
  }

  if (!user || !user.isAdmin) {
    return (
      <ArcadeBackdrop>
        <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
          <div className={cx(GLASS_CARD, "w-full p-6")}>
            <div className="text-4xl">🛡️</div>
            <h1 className="mt-3 text-xl font-black text-white">Admin Access Only</h1>
            <p className="mt-1.5 text-xs text-white/60">
              {user
                ? `Signed in as @${user.username}. Only admin accounts can view this dashboard.`
                : "Please sign in with an admin account to access the control center."}
            </p>
            <Link
              href="/"
              className={cx(
                "mt-5 inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#2EE59D] text-sm font-black text-[#04140D] hover:brightness-105",
                FOCUS_RING
              )}
            >
              ← Back to Word Antakshari
            </Link>
          </div>
        </main>
      </ArcadeBackdrop>
    );
  }

  const counts = overview?.counts;
  const maxChartVal = Math.max(
    1,
    ...(overview?.dailyChart || []).map((d) => Math.max(d.matches, d.signups))
  );

  const TABS: { id: AdminTab; label: string; badge?: number }[] = [
    { id: "overview", label: "Overview 📊" },
    { id: "feedback", label: "Feedback 💬", badge: counts?.pendingFeedback || 0 },
    { id: "dictionary", label: "Dictionary 📖", badge: counts?.customWordsCount || 0 },
    { id: "players", label: "Players 👥", badge: counts?.totalUsers || 0 },
    { id: "matches", label: "Matches 🎮" },
  ];

  return (
    <ArcadeBackdrop>
      <main className="mx-auto min-h-dvh w-full max-w-6xl px-4 pb-12 pt-4 sm:px-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-sky-400/40 bg-sky-500/15 text-lg">
              🛡️
            </span>
            <div>
              <h1 className="text-lg font-black text-white sm:text-xl">
                Word Antakshari Admin
              </h1>
              <p className="text-xs text-white/55">
                Signed in as <span className="font-mono text-[#7BFFC8]">@{user.username}</span>
                {overview && (
                  <>
                    {" • "}
                    <span className="text-emerald-300 font-semibold">
                      🟢 {overview.live.onlinePlayers} online
                    </span>
                    {" • "}
                    <span>{overview.live.liveMatchesCount} live rooms</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loading}
              className={cx(
                "rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-xs font-bold text-white transition hover:bg-white/[0.1] disabled:opacity-50",
                FOCUS_RING
              )}
            >
              {loading ? "Refreshing…" : "↻ Refresh"}
            </button>
            <Link
              href="/"
              className={cx(
                "rounded-xl bg-[#2EE59D] px-3.5 py-2 text-xs font-black text-[#04140D] transition hover:brightness-105",
                FOCUS_RING
              )}
            >
              ← Back to Game
            </Link>
          </div>
        </header>

        {errorMsg && (
          <div className="mt-4 rounded-2xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 px-4 py-2.5 text-xs font-semibold text-[#FFB3BE]">
            {errorMsg}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="no-scrollbar mt-4 flex gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-black/40 p-1">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cx(
                  "flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition",
                  active
                    ? "bg-white/[0.12] text-[#7BFFC8]"
                    : "text-white/55 hover:text-white",
                  FOCUS_RING
                )}
              >
                <span>{t.label}</span>
                {typeof t.badge === "number" && t.badge > 0 && (
                  <span
                    className={cx(
                      "rounded-full px-1.5 py-[1px] font-mono text-[10px] font-black",
                      t.id === "feedback"
                        ? "bg-[#FF4D67] text-white"
                        : "bg-white/15 text-white/80"
                    )}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="mt-5">
          {tab === "overview" && overview && (
            <div className="space-y-5">
              {/* KPI Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className={cx(GLASS_CARD, "p-3.5")}>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Online Now
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-[#7BFFC8]">
                    {overview.live.onlinePlayers}
                  </p>
                  <p className="text-[11px] text-white/55">
                    {overview.live.liveMatchesCount} live matches
                  </p>
                </div>

                <div className={cx(GLASS_CARD, "p-3.5")}>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Total Players
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-white">
                    {overview.counts.totalUsers}
                  </p>
                  <p className="text-[11px] text-[#7BFFC8]">
                    +{overview.counts.usersLast24h} in 24h • +{overview.counts.usersLast7d} 7d
                  </p>
                </div>

                <div className={cx(GLASS_CARD, "p-3.5")}>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Matches Played
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-sky-300">
                    {overview.counts.totalMatches}
                  </p>
                  <p className="text-[11px] text-white/55">
                    +{overview.counts.matchesLast24h} in last 24h
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setTab("feedback")}
                  className={cx(
                    GLASS_CARD,
                    "p-3.5 text-left transition hover:border-amber-400/50",
                    FOCUS_RING
                  )}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Pending Inbox
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-amber-300">
                    {overview.counts.pendingFeedback}
                  </p>
                  <p className="text-[11px] text-white/55">
                    {overview.counts.pendingMissingWords} missing word flags
                  </p>
                </button>

                <div className={cx(GLASS_CARD, "p-3.5")}>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Daily Sprint Today
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-violet-300">
                    {overview.counts.dailyParticipantsToday}
                  </p>
                  <p className="text-[11px] text-white/55">
                    {overview.counts.dailySubmissionsTotal} all-time runs
                  </p>
                </div>

                <div className={cx(GLASS_CARD, "p-3.5")}>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Google Auth Users
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-white">
                    {overview.counts.googleUsersCount}
                  </p>
                  <p className="text-[11px] text-white/55">
                    {overview.counts.customWordsCount} custom words added
                  </p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {/* 7-Day Activity Bars */}
                <section className={cx(GLASS_CARD, "p-4")}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-white">
                      📈 Last 7 Days Activity
                    </h2>
                    <div className="flex items-center gap-3 text-[11px] text-white/60">
                      <span className="flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded-sm bg-[#2EE59D]" /> Matches
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" /> Signups
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-7 items-end gap-2 h-40 pt-4">
                    {overview.dailyChart.map((d) => {
                      const matchH = Math.max(4, Math.round((d.matches / maxChartVal) * 100));
                      const signupH = Math.max(4, Math.round((d.signups / maxChartVal) * 100));
                      return (
                        <div key={d.dateKey} className="flex h-full flex-col items-center justify-end gap-1">
                          <div className="flex items-end gap-1 h-28 w-full justify-center">
                            <div
                              title={`${d.matches} matches`}
                              style={{ height: `${matchH}%` }}
                              className="w-3 rounded-t bg-[#2EE59D]/85 transition-all"
                            />
                            <div
                              title={`${d.signups} signups`}
                              style={{ height: `${signupH}%` }}
                              className="w-3 rounded-t bg-sky-400/85 transition-all"
                            />
                          </div>
                          <span className="font-mono text-[10px] font-bold text-white/75">
                            {d.matches}/{d.signups}
                          </span>
                          <span className="text-[9px] text-white/45">{d.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Live Rooms + Today's Top Daily */}
                <div className="space-y-4">
                  <section className={cx(GLASS_CARD, "p-4")}>
                    <h2 className="text-sm font-extrabold text-white">
                      🔴 Live Rooms ({overview.live.activeRooms.length})
                    </h2>
                    {overview.live.activeRooms.length === 0 ? (
                      <p className="mt-3 text-xs text-white/45">
                        No active matches running right this second.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {overview.live.activeRooms.map((m) => (
                          <li
                            key={m.roomCode}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/35 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-bold text-white">
                                #{m.roomCode} • {m.players.map((p) => `${p.name} (${p.score})`).join(" vs ")}
                              </p>
                              <p className="text-[10px] text-white/55">
                                {m.wordCount} words • 👀 {m.spectatorCount} watching
                              </p>
                            </div>
                            <Link
                              href={`/?spectate=${m.roomCode}`}
                              className="shrink-0 rounded-xl border border-[#2EE59D]/40 bg-[#2EE59D]/15 px-2.5 py-1 text-[11px] font-black text-[#7BFFC8]"
                            >
                              Watch 👀
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className={cx(GLASS_CARD, "p-4")}>
                    <h2 className="text-sm font-extrabold text-white">
                      🎯 Today&apos;s Daily Sprint Leaders
                    </h2>
                    {overview.topDailyToday.length === 0 ? (
                      <p className="mt-3 text-xs text-white/45">
                        No Daily Sprint entries recorded yet today.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {overview.topDailyToday.map((row) => (
                          <li
                            key={row.username}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/35 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-black text-amber-300">
                                #{row.rank}
                              </span>
                              <span className="truncate font-bold text-white">
                                {row.displayName}
                              </span>
                              <span className="text-[10px] text-[#7BFFC8]">@{row.username}</span>
                            </div>
                            <span className="font-mono font-black text-[#7BFFC8]">
                              {row.score} pts ({row.wordsCount}w)
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            </div>
          )}

          {tab === "feedback" && (
            <div className="space-y-4">
              {/* Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: "all", label: "All Types" },
                    { id: "missing_word", label: "📖 Missing Words" },
                    { id: "bug", label: "🐛 Bugs" },
                    { id: "idea", label: "💡 Ideas" },
                    { id: "general", label: "⭐ General" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFbCategory(f.id)}
                      className={cx(
                        "rounded-xl border px-3 py-1.5 text-xs font-bold transition",
                        fbCategory === f.id
                          ? "border-[#2EE59D]/60 bg-[#2EE59D]/15 text-[#7BFFC8]"
                          : "border-white/10 bg-black/35 text-white/60 hover:text-white"
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {["all", "pending", "approved", "reviewed", "dismissed"].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setFbStatus(s)}
                      className={cx(
                        "rounded-xl border px-2.5 py-1 text-[11px] font-bold capitalize transition",
                        fbStatus === s
                          ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                          : "border-white/10 bg-black/35 text-white/55 hover:text-white"
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {feedbackItems.length === 0 ? (
                <div className={cx(GLASS_CARD, "p-8 text-center text-xs text-white/50")}>
                  No feedback items matching these filters yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {feedbackItems.map((item) => {
                    const isBusy = busyId === item.id;
                    return (
                      <div key={item.id} className={cx(GLASS_CARD, "p-4")}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cx(
                                "rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase",
                                CATEGORY_BADGES[item.category] || CATEGORY_BADGES.general
                              )}
                            >
                              {item.category.replace("_", " ")}
                            </span>
                            <span
                              className={cx(
                                "rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase",
                                STATUS_BADGES[item.status] || STATUS_BADGES.pending
                              )}
                            >
                              {item.status}
                            </span>
                            {item.rating && (
                              <span className="text-xs font-bold text-amber-300">
                                {"★".repeat(item.rating)}
                                <span className="text-white/25">{"★".repeat(5 - item.rating)}</span>
                              </span>
                            )}
                            {item.context && (
                              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-white/55">
                                {item.context}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-white/45">
                            {formatMatchDateTime(item.createdAt)}
                          </span>
                        </div>

                        {item.flaggedWord && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <span className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-1 font-mono text-sm font-black uppercase text-amber-200">
                              {item.flaggedWord}
                            </span>
                            {item.inDictionary && (
                              <span className="text-[11px] font-bold text-[#7BFFC8]">
                                ✓ Already in dictionary
                              </span>
                            )}
                          </div>
                        )}

                        <p className="mt-2.5 whitespace-pre-wrap text-sm text-white/90">
                          {item.message}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                          <div className="flex items-center gap-2 text-xs text-white/60">
                            {item.user ? (
                              <>
                                <UserAvatar
                                  name={item.user.displayName}
                                  avatarColor={item.user.avatarColor}
                                  avatarEmoji={item.user.avatarEmoji}
                                  avatarImage={item.user.avatarImage}
                                  size="xs"
                                />
                                <span className="font-bold text-white">{item.user.displayName}</span>
                                <span className="font-mono text-[#7BFFC8]">
                                  @{item.user.username}
                                </span>
                              </>
                            ) : (
                              <span>Guest visitor</span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.flaggedWord && !item.inDictionary && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleApproveWordFromFeedback(item.id, item.flaggedWord)
                                }
                                className="rounded-xl bg-[#2EE59D] px-3 py-1.5 text-[11px] font-black text-[#04140D] hover:brightness-105 disabled:opacity-50"
                              >
                                Approve &amp; Add Word ✓
                              </button>
                            )}
                            {item.status !== "reviewed" && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleFeedbackStatus(item.id, "reviewed")}
                                className="rounded-xl border border-sky-400/35 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                              >
                                Mark Reviewed
                              </button>
                            )}
                            {item.status !== "dismissed" && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleFeedbackStatus(item.id, "dismissed")}
                                className="rounded-xl border border-white/15 bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-bold text-white/65 hover:text-white disabled:opacity-50"
                              >
                                Dismiss
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteFeedback(item.id)}
                              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "dictionary" && (
            <div className="space-y-4">
              <div className={cx(GLASS_CARD, "p-4")}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-white">
                      📖 Live Game Dictionary Manager
                    </h2>
                    <p className="mt-0.5 text-xs text-white/55">
                      Total recognized words:{" "}
                      <strong className="font-mono text-[#7BFFC8]">
                        {totalDictWords.toLocaleString()}
                      </strong>{" "}
                      ({customWords.length} custom added)
                    </p>
                  </div>
                </div>

                <form onSubmit={handleAddCustomWord} className="mt-3.5 flex gap-2">
                  <input
                    type="text"
                    value={newWordInput}
                    onChange={(e) =>
                      setNewWordInput(e.target.value.replace(/[^a-zA-Z]/g, "").toLowerCase())
                    }
                    placeholder="Add missing word instantly (e.g. selfie, chai, meme)…"
                    maxLength={32}
                    className="h-11 flex-1 rounded-xl border border-white/15 bg-black/50 px-3.5 text-sm font-semibold text-white placeholder:text-white/30 focus:border-[#2EE59D] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-11 shrink-0 rounded-xl bg-[#2EE59D] px-4 text-xs font-black text-[#04140D] hover:brightness-105"
                  >
                    + Add Live
                  </button>
                </form>

                {dictMsg && (
                  <p className="mt-2 text-xs font-semibold text-[#7BFFC8]">{dictMsg}</p>
                )}
              </div>

              <div className={cx(GLASS_CARD, "p-4")}>
                <h3 className="text-xs font-bold uppercase tracking-wider text-white/60">
                  Custom Approved Words ({customWords.length})
                </h3>
                {customWords.length === 0 ? (
                  <p className="mt-3 text-xs text-white/45">
                    No custom words added yet. Approve missing word flags from Feedback or add one
                    above!
                  </p>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {customWords.map((w) => (
                      <span
                        key={w.word}
                        className="inline-flex items-center gap-2 rounded-xl border border-[#2EE59D]/30 bg-[#2EE59D]/10 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <span className="font-mono uppercase text-[#7BFFC8]">{w.word}</span>
                        <span className="text-[10px] text-white/45">
                          by @{w.addedBy || "admin"}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleRemoveCustomWord(w.word)}
                          aria-label={`Remove ${w.word}`}
                          className="rounded px-1 text-white/45 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "players" && (
            <div className="space-y-3">
              <input
                type="text"
                value={playerQuery}
                onChange={(e) => setPlayerQuery(e.target.value)}
                placeholder="Search players by @username, display name, or email…"
                className="h-11 w-full rounded-2xl border border-white/15 bg-black/45 px-4 text-sm text-white placeholder:text-white/35 focus:border-[#2EE59D] focus:outline-none"
              />

              <div className="space-y-2">
                {players.map((p) => (
                  <div
                    key={p.id}
                    className={cx(
                      GLASS_CARD,
                      "flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        name={p.displayName}
                        avatarColor={p.avatarColor}
                        avatarEmoji={p.avatarEmoji}
                        avatarImage={p.avatarImage}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-bold text-white">{p.displayName}</span>
                          {p.hasGoogle && (
                            <span className="rounded bg-white/15 px-1.5 py-[1px] text-[9px] font-bold text-white/80">
                              Google
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[11px] text-[#7BFFC8]">
                          @{p.username}
                          {p.email ? ` • ${p.email}` : ""}
                        </p>
                        <p className="text-[10px] text-white/45">
                          Last seen: {formatLastSeen(p.lastSeenAt)} • Joined{" "}
                          {new Date(p.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-right font-mono">
                      <div>
                        <p className="font-black text-[#7BFFC8]">
                          {p.wins}W / {p.losses}L
                        </p>
                        <p className="text-[10px] text-white/45">{p.matchesPlayed} matches</p>
                      </div>
                      <div>
                        <p className="font-black text-amber-300">{p.totalScore} pts</p>
                        <p className="text-[10px] text-white/45">
                          🔥{p.bestStreak} • 🎯{p.dailyStreak}d
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "matches" && (
            <div className="space-y-2.5">
              {matches.length === 0 ? (
                <div className={cx(GLASS_CARD, "p-8 text-center text-xs text-white/50")}>
                  No matches recorded yet.
                </div>
              ) : (
                matches.map((m) => (
                  <div key={m.id} className={cx(GLASS_CARD, "p-3.5 text-xs")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-[#7BFFC8]">#{m.roomCode}</span>
                        <span className="text-white/50">
                          {Math.round(m.durationSeconds / 60)}m • {m.totalWords} words
                        </span>
                        {m.endReason && (
                          <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/60">
                            {m.endReason}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-white/45">
                        {formatMatchDateTime(m.createdAt)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {m.participants.map((mp, idx) => (
                        <span
                          key={`${m.id}-${idx}`}
                          className={cx(
                            "rounded-xl border px-2.5 py-1 text-[11px] font-bold",
                            mp.isWinner
                              ? "border-amber-400/45 bg-amber-400/15 text-amber-200"
                              : "border-white/10 bg-black/35 text-white/80"
                          )}
                        >
                          {mp.isWinner ? "🏆 " : ""}
                          {mp.playerName}: <span className="font-mono">{mp.score}</span> ({mp.wordsCount}w)
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </main>

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <span className="rounded-full border border-[#2EE59D]/40 bg-[#0D1513] px-4 py-2 text-xs font-bold text-[#7BFFC8] shadow-2xl">
            {toast}
          </span>
        </div>
      )}
    </ArcadeBackdrop>
  );
}

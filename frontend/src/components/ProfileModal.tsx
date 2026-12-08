"use client";

import { useEffect, useState } from "react";
import type { MatchHistoryItem, PublicUserProfile } from "../types/game";

interface ProfileModalProps {
  user: PublicUserProfile;
  onClose: () => void;
  onLogout: () => Promise<void>;
}

const AVATAR_BG: Record<string, string> = {
  emerald: "bg-emerald-600",
  sky: "bg-sky-600",
  violet: "bg-violet-600",
  amber: "bg-amber-600",
  rose: "bg-rose-600",
};

export function ProfileModal({ user, onClose, onLogout }: ProfileModalProps) {
  const [history, setHistory] = useState<MatchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/users/history?limit=25", {
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { history: MatchHistoryItem[] };
        if (active) setHistory(data.history || []);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const winRate =
    user.matchesPlayed > 0 ? Math.round((user.wins / user.matchesPlayed) * 100) : 0;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-md flex-col rounded-3xl border border-white/10 bg-[#0D1513]/95 p-4 text-white shadow-2xl backdrop-blur-2xl animate-pop-in"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base font-black text-white ${
                AVATAR_BG[user.avatarColor] || "bg-emerald-600"
              }`}
            >
              {user.displayName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-black">{user.displayName}</h2>
              <p className="truncate text-xs font-semibold text-[#7BFFC8]">
                @{user.username}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                await onLogout();
                onClose();
              }}
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20"
            >
              Log Out
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-neutral-300 hover:bg-white/20"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="mt-3 flex-1 space-y-4 overflow-y-auto pr-1">
          {/* Career Stats Grid */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
              <p className="font-mono text-lg font-black text-emerald-400">{user.wins}</p>
              <p className="text-[10px] font-bold text-neutral-400 uppercase">Wins</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
              <p className="font-mono text-lg font-black text-rose-400">{user.losses}</p>
              <p className="text-[10px] font-bold text-neutral-400 uppercase">Losses</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
              <p className="font-mono text-lg font-black text-amber-300">{user.draws}</p>
              <p className="text-[10px] font-bold text-neutral-400 uppercase">Draws</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
              <p className="font-mono text-lg font-black text-sky-400">{winRate}%</p>
              <p className="text-[10px] font-bold text-neutral-400 uppercase">Win Rate</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-black/40 p-3 text-center text-xs">
            <div>
              <p className="font-mono text-sm font-black text-white">{user.bestMatchScore}</p>
              <p className="text-[10px] text-neutral-400">Best Score</p>
            </div>
            <div>
              <p className="font-mono text-sm font-black text-amber-300">
                {user.currentStreak} / {user.bestStreak}
              </p>
              <p className="text-[10px] text-neutral-400">Streak (Cur/Best)</p>
            </div>
            <div>
              <p className="truncate font-bold uppercase text-sky-300">
                {user.longestWord || "—"}
              </p>
              <p className="text-[10px] text-neutral-400">Longest Word</p>
            </div>
          </div>

          {/* Match History */}
          <div>
            <h3 className="text-xs font-bold tracking-wider text-neutral-400 uppercase">
              Recent Matches ({user.matchesPlayed} Total)
            </h3>

            {loading ? (
              <p className="py-6 text-center text-xs text-neutral-400 animate-pulse">
                Loading match history...
              </p>
            ) : history.length === 0 ? (
              <div className="mt-2 rounded-2xl border border-white/10 bg-black/30 p-4 text-center text-xs text-neutral-400">
                No matches played yet. Start or join a game to record your stats!
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                {history.map((m) => {
                  const me = m.participants.find((p) => p.userId === user.id);
                  const isDraw = m.winnerName === "Tie" || m.endReason === "draw_agreed";
                  const won = Boolean(me?.isWinner);
                  const badge = isDraw
                    ? { label: "DRAW", cls: "bg-amber-500/20 text-amber-300" }
                    : won
                    ? { label: "WON", cls: "bg-emerald-500/20 text-emerald-300" }
                    : { label: "LOST", cls: "bg-rose-500/20 text-rose-300" };
                  const isExpanded = expandedMatchId === m.id;

                  return (
                    <div
                      key={m.id}
                      className="rounded-2xl border border-white/10 bg-black/40 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className="font-bold text-neutral-200">
                            {m.participants.length}P • {Math.round(m.durationSeconds / 60)}m
                          </span>
                          <span className="font-mono text-[10px] text-neutral-500">
                            #{m.roomCode}
                          </span>
                        </div>
                        <span className="text-[10px] text-neutral-500">
                          {new Date(m.createdAt).toLocaleDateString()}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.participants.map((p, idx) => (
                          <span
                            key={`${m.id}-${idx}`}
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                              p.userId === user.id
                                ? "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                                : "bg-white/5 text-neutral-300"
                            }`}
                          >
                            {p.playerName}: <strong>{p.score}</strong>
                          </span>
                        ))}
                      </div>

                      {m.words.length > 0 && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMatchId(isExpanded ? null : m.id)
                            }
                            className="text-[11px] font-bold text-emerald-400 hover:underline"
                          >
                            {isExpanded
                              ? "Hide words ▲"
                              : `View word chain (${m.totalWords} words) ▼`}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 flex flex-wrap gap-1 rounded-xl bg-black/50 p-2">
                              {m.words.map((w, wi) => (
                                <span
                                  key={`${m.id}-w-${wi}`}
                                  className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200"
                                >
                                  {w.word} (+{w.score}
                                  {w.speedBonus ? "⚡" : ""})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

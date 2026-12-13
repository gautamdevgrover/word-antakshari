"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  playMatchStart,
  playTick,
  playVictory,
  playWordAccepted,
  playWordRejected,
  unlockAudio,
} from "../lib/sound";
import { ConfettiBurst } from "./ConfettiBurst";
import { UserAvatar } from "./UserAvatar";
import { FOCUS_RING, TactileButton, WordTile, cx } from "./WordBrand";
import type { DailyChallengeSummary, DailyWordItem } from "../types/game";

interface DailyChallengeModalProps {
  currentUserId?: string | null;
  onClose: () => void;
  onDailyCompleted?: (newStreak: number) => void;
}

interface ActiveRun {
  runId: string;
  dateKey: string;
  seedWord: string;
  requiredLetter: string;
  expiresAt: number;
  isOfficial: boolean;
  score: number;
  words: DailyWordItem[];
}

interface FinishedRunSummary {
  dateKey: string;
  seedWord: string;
  score: number;
  wordsCount: number;
  longestWord: string | null;
  words: DailyWordItem[];
  isOfficial: boolean;
  rank: number | null;
  totalParticipants: number;
  dailyStreak: number;
}

function formatCountdown(targetIso: string): string {
  const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
  const hrs = Math.floor(diff / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  return `${hrs}h ${mins}m`;
}

export function DailyChallengeModal({
  currentUserId,
  onClose,
  onDailyCompleted,
}: DailyChallengeModalProps) {
  const [summary, setSummary] = useState<DailyChallengeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeRun, setActiveRun] = useState<ActiveRun | null>(null);
  const [finishedResult, setFinishedResult] = useState<FinishedRunSummary | null>(null);
  const [remainingSec, setRemainingSec] = useState(60);
  const [wordInput, setWordInput] = useState("");
  const [submittingWord, setSubmittingWord] = useState(false);
  const [wordError, setWordError] = useState<string | null>(null);
  const [flaggedNotice, setFlaggedNotice] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const finishingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const chainEndRef = useRef<HTMLDivElement | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/daily", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Could not load today's Daily Sprint.");
        return;
      }
      const data = (await res.json()) as DailyChallengeSummary;
      setSummary(data);
    } catch {
      setError("Network error while loading Daily Challenge.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const finishSprint = useCallback(
    async (runId: string) => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      try {
        const res = await fetch("/api/daily/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ runId }),
        });
        const data = (await res.json()) as FinishedRunSummary & {
          leaderboard?: DailyChallengeSummary["leaderboard"];
          error?: string;
        };
        if (res.ok) {
          playVictory();
          setActiveRun(null);
          setFinishedResult(data);
          if (data.dailyStreak) {
            onDailyCompleted?.(data.dailyStreak);
          }
          await loadSummary();
        } else {
          setError(data.error || "Could not finish Daily Sprint.");
          setActiveRun(null);
        }
      } catch {
        setError("Network error finishing Daily Sprint.");
        setActiveRun(null);
      } finally {
        finishingRef.current = false;
      }
    },
    [loadSummary, onDailyCompleted]
  );

  // Sprint countdown clock
  useEffect(() => {
    if (!activeRun) return;
    let lastTickSec = -1;
    const tick = () => {
      const ms = Math.max(0, activeRun.expiresAt - Date.now());
      const sec = Math.ceil(ms / 1000);
      setRemainingSec(sec);
      if (sec > 0 && sec <= 5 && sec !== lastTickSec) {
        lastTickSec = sec;
        playTick(sec <= 2);
      }
      if (ms <= 0) {
        void finishSprint(activeRun.runId);
      }
    };
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [activeRun, finishSprint]);

  useEffect(() => {
    if (activeRun) {
      chainEndRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [activeRun?.words.length, activeRun]);

  const handleStartSprint = async () => {
    unlockAudio();
    setError(null);
    setFinishedResult(null);
    setWordError(null);
    setFlaggedNotice(null);
    finishingRef.current = false;

    try {
      const res = await fetch("/api/daily/start", {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json()) as {
        runId: string;
        dateKey: string;
        seedWord: string;
        requiredLetter: string;
        expiresAt: number;
        isOfficial: boolean;
        error?: string;
      };
      if (!res.ok || !data.runId) {
        setError(data.error || "Could not start Daily Sprint.");
        return;
      }
      playMatchStart();
      setWordInput("");
      setActiveRun({
        runId: data.runId,
        dateKey: data.dateKey,
        seedWord: data.seedWord,
        requiredLetter: data.requiredLetter,
        expiresAt: data.expiresAt,
        isOfficial: data.isOfficial,
        score: 0,
        words: [],
      });
    } catch {
      setError("Network error starting sprint.");
    }
  };

  const handleSubmitWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRun || submittingWord) return;
    const clean = wordInput.trim().toLowerCase().replace(/[^a-z]/g, "");
    if (!clean) return;

    setSubmittingWord(true);
    setWordError(null);
    setFlaggedNotice(null);
    try {
      const res = await fetch("/api/daily/word", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ runId: activeRun.runId, word: clean }),
      });
      const data = (await res.json()) as {
        valid?: boolean;
        entry?: DailyWordItem;
        totalScore?: number;
        requiredLetter?: string;
        error?: string;
      };
      if (!res.ok || !data.valid || !data.entry) {
        playWordRejected();
        setWordError(data.error || "Word not accepted.");
        return;
      }

      playWordAccepted(true);
      setWordInput("");
      setActiveRun((prev) =>
        prev
          ? {
              ...prev,
              score: data.totalScore ?? prev.score + data.entry!.score,
              requiredLetter: data.requiredLetter || prev.requiredLetter,
              words: [...prev.words, data.entry!],
            }
          : null
      );
      inputRef.current?.focus();
    } catch {
      setWordError("Network error submitting word.");
    } finally {
      setSubmittingWord(false);
    }
  };

  const handleFlagMissingWord = async (msg: string) => {
    const match = msg.match(/"([A-Z]+)"/i);
    const flagged = match?.[1]?.toLowerCase() || "";
    if (!flagged) return;
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          category: "missing_word",
          flaggedWord: flagged,
          context: "daily_sprint",
        }),
      });
      setFlaggedNotice(`Flagged "${flagged.toUpperCase()}" for dictionary review!`);
    } catch {
      // Ignore
    }
  };

  const handleShareDaily = async () => {
    const target = finishedResult || (summary?.myEntry
      ? {
          dateKey: summary.dateKey,
          seedWord: summary.seedWord,
          score: summary.myEntry.score,
          wordsCount: summary.myEntry.wordsCount,
          longestWord: summary.myEntry.longestWord,
          rank: summary.myEntry.rank,
          totalParticipants: summary.totalParticipants,
          dailyStreak: summary.dailyStreak,
        }
      : null);
    if (!target) return;

    const shareUrl = window.location.origin;
    const text =
      `⚡ Word Antakshari Daily Sprint (${target.dateKey})\n` +
      `🌱 Seed: ${target.seedWord.toUpperCase()}\n` +
      `🏆 Score: ${target.score} pts (${target.wordsCount} words)` +
      (target.rank ? ` • Rank #${target.rank}/${target.totalParticipants}` : "") +
      (target.longestWord ? `\n📏 Best word: ${target.longestWord.toUpperCase()}` : "") +
      (target.dailyStreak >= 2 ? `\n🔥 ${target.dailyStreak}-Day Streak!` : "") +
      `\n\nBeat my score 👉 ${shareUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: "Word Antakshari Daily Sprint", text, url: shareUrl });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      // Ignore
    }
  };

  const seedWord = activeRun?.seedWord || summary?.seedWord || "APPLE";

  return (
    <div
      onClick={activeRun ? undefined : onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
    >
      {finishedResult?.isOfficial && <ConfettiBurst />}
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-title"
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#0D1513] p-5 text-white shadow-2xl sm:rounded-3xl animate-pop-in"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <h2 id="daily-title" className="text-lg font-extrabold text-white">
                🎯 Daily 60s Word Sprint
              </h2>
              {summary && summary.dailyStreak > 0 && (
                <span className="rounded-full border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[11px] font-black text-amber-300">
                  🔥 {summary.dailyStreak}d
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-white/55">
              {summary
                ? `${summary.dateKey} • Next puzzle in ${formatCountdown(summary.nextResetAt)}`
                : "One shared starting word for everyone today!"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Daily Challenge"
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/60 hover:bg-white/[0.1] hover:text-white",
              FOCUS_RING
            )}
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 px-3 py-2 text-xs font-semibold text-[#FFB3BE]">
            {error}
          </div>
        )}

        {/* Active Sprint View */}
        {activeRun ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between rounded-2xl border border-[#2EE59D]/35 bg-black/45 px-3.5 py-2.5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                  Sprint Score
                </p>
                <p className="font-mono text-2xl font-black text-[#7BFFC8]">{activeRun.score}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                  Start With
                </p>
                <WordTile ch={activeRun.requiredLetter} lit className="mt-0.5 !h-9 !w-9 !text-lg" />
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                  Time Left
                </p>
                <p
                  className={cx(
                    "font-mono text-2xl font-black",
                    remainingSec <= 10 ? "text-[#FF4D67] animate-pulse" : "text-white"
                  )}
                >
                  {remainingSec}s
                </p>
              </div>
            </div>

            {/* Word Chain List */}
            <div className="mt-3 flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-black/35 p-3 space-y-1.5 min-h-[160px] max-h-[240px]">
              <div className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs">
                <span className="font-bold text-amber-200">
                  🌱 Seed: {activeRun.seedWord.toUpperCase()}
                </span>
                <span className="font-mono text-[11px] font-bold text-amber-300">
                  → {activeRun.seedWord[activeRun.seedWord.length - 1]!.toUpperCase()}
                </span>
              </div>

              {activeRun.words.map((w, idx) => (
                <div
                  key={`${w.word}-${idx}`}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-[#121D1A] px-3 py-1.5 text-xs animate-pop-in"
                >
                  <span className="font-bold text-white">
                    <span className="mr-1.5 font-mono text-white/40">#{idx + 1}</span>
                    {w.word}
                  </span>
                  <span className="font-mono font-black text-[#7BFFC8]">
                    +{w.score}
                    {w.speedBonus > 0 ? " ⚡" : ""}
                  </span>
                </div>
              ))}
              <div ref={chainEndRef} />
            </div>

            {wordError && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[#FF4D67]/40 bg-[#FF4D67]/15 px-3 py-1.5 text-[11px] font-semibold text-[#FFB3BE]">
                <span className="truncate">{wordError}</span>
                {wordError.includes("not a recognized English word") && (
                  <button
                    type="button"
                    onClick={() => void handleFlagMissingWord(wordError)}
                    className="shrink-0 rounded-lg bg-white/15 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-white/25"
                  >
                    Flag word?
                  </button>
                )}
              </div>
            )}
            {flaggedNotice && (
              <p className="mt-1 text-center text-[11px] font-semibold text-[#7BFFC8]">
                {flaggedNotice}
              </p>
            )}

            <form onSubmit={handleSubmitWord} className="mt-2.5 flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={wordInput}
                onChange={(e) => setWordInput(e.target.value.replace(/[^a-zA-Z]/g, "").toLowerCase())}
                placeholder={`Type word starting with ${activeRun.requiredLetter.toUpperCase()}…`}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="send"
                className="h-12 flex-1 rounded-xl border border-white/15 bg-black/50 px-3.5 text-base font-bold text-white placeholder:text-white/30 focus:border-[#2EE59D] focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingWord || !wordInput.trim()}
                className="h-12 rounded-xl bg-[#2EE59D] px-4 text-sm font-black text-[#04140D] transition active:scale-95 disabled:opacity-45"
              >
                Send
              </button>
            </form>
          </div>
        ) : (
          /* Overview + Result + Today's Leaderboard */
          <div className="mt-4 flex-1 overflow-y-auto space-y-4 pr-0.5">
            {/* Seed Word Card */}
            <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 text-center">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/45">
                Today&apos;s Starting Word
              </p>
              <div className="mt-2 flex justify-center gap-1.5">
                {seedWord
                  .toUpperCase()
                  .split("")
                  .map((ch, idx) => (
                    <WordTile
                      key={`${ch}-${idx}`}
                      ch={ch}
                      lit={idx === seedWord.length - 1}
                      className="!h-10 !w-9 !text-lg font-mono"
                    />
                  ))}
              </div>
              <p className="mt-2 text-[11px] text-white/60">
                Chain as many words as you can in <strong>60 seconds</strong>! +4 speed bonus for
                answers under 5s.
              </p>
            </div>

            {/* Fresh Finish Banner OR Existing Official Score */}
            {finishedResult ? (
              <div className="rounded-2xl border border-[#2EE59D]/45 bg-[#2EE59D]/10 p-3.5 text-center">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#7BFFC8]">
                  {finishedResult.isOfficial ? "🎉 Official Score Recorded!" : "⚡ Practice Run Complete"}
                </p>
                <p className="mt-1 font-mono text-3xl font-black text-white">
                  {finishedResult.score} <span className="text-sm text-white/60">pts</span>
                </p>
                <p className="text-xs text-white/70">
                  {finishedResult.wordsCount} words
                  {finishedResult.longestWord
                    ? ` • Best: ${finishedResult.longestWord.toUpperCase()}`
                    : ""}
                  {finishedResult.rank
                    ? ` • Rank #${finishedResult.rank} of ${finishedResult.totalParticipants}`
                    : ""}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleShareDaily()}
                    className="rounded-xl bg-[#2EE59D] py-2 text-xs font-black text-[#04140D] hover:brightness-105"
                  >
                    {copiedShare ? "Copied Score ✓" : "🚀 Share Result"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStartSprint()}
                    className="rounded-xl border border-white/15 bg-white/[0.06] py-2 text-xs font-bold text-white hover:bg-white/[0.12]"
                  >
                    Practice Again
                  </button>
                </div>
              </div>
            ) : loading ? (
              <p className="py-4 text-center text-xs text-white/50">Loading challenge…</p>
            ) : summary?.myEntry ? (
              <div className="rounded-2xl border border-[#2EE59D]/35 bg-[#2EE59D]/10 p-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-[#7BFFC8]">✓ Completed Today</p>
                    <p className="font-mono text-2xl font-black text-white">
                      {summary.myEntry.score} pts{" "}
                      <span className="text-xs font-semibold text-white/65">
                        ({summary.myEntry.wordsCount} words)
                      </span>
                    </p>
                    {summary.myEntry.rank && (
                      <p className="text-[11px] text-white/60">
                        Rank #{summary.myEntry.rank} of {summary.totalParticipants} today
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleShareDaily()}
                      className="rounded-xl bg-[#2EE59D] px-3 py-1.5 text-xs font-black text-[#04140D]"
                    >
                      {copiedShare ? "Copied ✓" : "Share 🚀"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStartSprint()}
                      className="rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-bold text-white/80"
                    >
                      Practice
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <TactileButton onClick={() => void handleStartSprint()}>
                <span>⚡</span>
                <span>Start Today&apos;s Official Sprint (60s)</span>
              </TactileButton>
            )}

            {/* Today's Top Leaderboard */}
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-extrabold uppercase tracking-wider text-white/75">
                  🏆 Today&apos;s Top Sprinters
                </span>
                <span className="text-white/45">{summary?.totalParticipants ?? 0} played</span>
              </div>

              {!summary || summary.leaderboard.length === 0 ? (
                <p className="rounded-2xl border border-white/10 bg-black/30 p-4 text-center text-xs text-white/50">
                  Be the first on today&apos;s leaderboard!
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {summary.leaderboard.map((row) => {
                    const isMe = Boolean(currentUserId && row.userId === currentUserId);
                    const badge =
                      row.rank === 1
                        ? "🥇"
                        : row.rank === 2
                        ? "🥈"
                        : row.rank === 3
                        ? "🥉"
                        : `#${row.rank}`;
                    return (
                      <li
                        key={row.userId}
                        className={cx(
                          "flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs",
                          isMe
                            ? "border-[#2EE59D]/55 bg-[#2EE59D]/10"
                            : "border-white/10 bg-black/35"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="w-6 shrink-0 text-center font-black">{badge}</span>
                          <UserAvatar
                            name={row.displayName}
                            avatarColor={row.avatarColor}
                            avatarEmoji={row.avatarEmoji}
                            avatarImage={row.avatarImage}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-bold text-white">
                              {row.displayName}
                              {isMe ? " (You)" : ""}
                            </p>
                            <p className="truncate text-[10px] text-white/50">
                              {row.wordsCount}w
                              {row.longestWord ? ` • ${row.longestWord.toUpperCase()}` : ""}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-black text-[#7BFFC8]">
                          {row.score}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

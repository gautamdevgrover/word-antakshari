"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  playDefeat,
  playMatchStart,
  playTick,
  playTie,
  playTurnTimeout,
  playVictory,
  playWordAccepted,
  playWordRejected,
  unlockAudio,
} from "../lib/sound";
import { ConfettiBurst } from "./ConfettiBurst";
import { FOCUS_RING, TactileButton, WordTile, cx } from "./WordBrand";

interface DemoWordEntry {
  word: string;
  by: "player" | "bot";
  score: number;
  timestamp: number;
}

interface DemoMatchState {
  demoId: string;
  startedAt: number;
  expiresAt: number;
  turnExpiresAt: number;
  currentTurn: "player" | "bot";
  requiredLetter: string | null;
  lastWord: string | null;
  usedWords: string[];
  words: DemoWordEntry[];
  playerScore: number;
  botScore: number;
}

interface DemoMatchModalProps {
  onClose: () => void;
  onPromptSignIn: () => void;
}

export function DemoMatchModal({ onClose, onPromptSignIn }: DemoMatchModalProps) {
  const [match, setMatch] = useState<DemoMatchState | null>(null);
  const [loading, setLoading] = useState(true);
  const [ended, setEnded] = useState(false);
  const [matchRemainingSec, setMatchRemainingSec] = useState(60);
  const [turnRemainingSec, setTurnRemainingSec] = useState(15);
  const [wordInput, setWordInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [wordError, setWordError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const timeoutPendingRef = useRef(false);
  const botPendingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const chainEndRef = useRef<HTMLDivElement | null>(null);

  const startDemo = useCallback(async () => {
    unlockAudio();
    setLoading(true);
    setEnded(false);
    setLoadError(null);
    setWordError(null);
    setWordInput("");
    timeoutPendingRef.current = false;
    botPendingRef.current = false;

    try {
      const res = await fetch("/api/demo/start", { method: "POST" });
      if (!res.ok) {
        setLoadError("Could not start Demo Match. Please try signing in directly.");
        return;
      }
      const data = (await res.json()) as DemoMatchState;
      playMatchStart();
      setMatch(data);
    } catch {
      setLoadError("Network error starting demo match.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void startDemo();
  }, [startDemo]);

  // Match + Turn clocks
  useEffect(() => {
    if (!match || ended) return;
    let lastTurnTick = -1;

    const timer = setInterval(() => {
      const now = Date.now();
      const matchLeft = Math.max(0, Math.ceil((match.expiresAt - now) / 1000));
      const turnLeft = Math.max(0, Math.ceil((match.turnExpiresAt - now) / 1000));
      setMatchRemainingSec(matchLeft);
      setTurnRemainingSec(turnLeft);

      if (match.currentTurn === "player" && turnLeft > 0 && turnLeft <= 3 && turnLeft !== lastTurnTick) {
        lastTurnTick = turnLeft;
        playTick(turnLeft === 1);
      }

      if (matchLeft <= 0) {
        setEnded(true);
        if (match.playerScore > match.botScore) playVictory();
        else if (match.playerScore < match.botScore) playDefeat();
        else playTie();
        return;
      }

      if (turnLeft <= 0 && match.currentTurn === "player" && !timeoutPendingRef.current) {
        timeoutPendingRef.current = true;
        playTurnTimeout();
        void fetch("/api/demo/timeout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ demoId: match.demoId }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((next: DemoMatchState | null) => {
            if (next) {
              setWordError("Time's up! +5 pts to WordBot Demo.");
              setMatch(next);
            }
          })
          .finally(() => {
            timeoutPendingRef.current = false;
          });
      }
    }, 200);

    return () => clearInterval(timer);
  }, [match, ended]);

  // Trigger Bot turn smoothly after ~950ms
  useEffect(() => {
    if (!match || ended || match.currentTurn !== "bot" || botPendingRef.current) return;
    botPendingRef.current = true;

    const timer = setTimeout(() => {
      void fetch("/api/demo/bot-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoId: match.demoId }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((next: DemoMatchState | null) => {
          if (next) {
            playWordAccepted(false);
            setMatch(next);
            inputRef.current?.focus();
          }
        })
        .finally(() => {
          botPendingRef.current = false;
        });
    }, 950);

    return () => {
      clearTimeout(timer);
      botPendingRef.current = false;
    };
  }, [match, ended]);

  useEffect(() => {
    chainEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [match?.words.length]);

  const handleSubmitWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || ended || submitting || match.currentTurn !== "player") return;
    const clean = wordInput.trim().toLowerCase().replace(/[^a-z]/g, "");
    if (!clean) return;

    setSubmitting(true);
    setWordError(null);
    try {
      const res = await fetch("/api/demo/word", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoId: match.demoId, word: clean }),
      });
      const data = (await res.json()) as DemoMatchState & { error?: string };
      if (!res.ok) {
        playWordRejected();
        setWordError(data.error || "Invalid word.");
        return;
      }
      playWordAccepted(true);
      setWordInput("");
      setMatch(data);
    } catch {
      setWordError("Network error submitting word.");
    } finally {
      setSubmitting(false);
    }
  };

  const didWin = Boolean(match && match.playerScore > match.botScore);

  return (
    <div
      onClick={ended ? onClose : undefined}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
    >
      {ended && didWin && <ConfettiBurst />}
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="demo-title"
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#0D1513] p-5 text-white shadow-2xl sm:rounded-3xl animate-pop-in"
      >
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#2EE59D]/40 bg-[#2EE59D]/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#7BFFC8]">
              ⚡ Instant Practice Demo
            </span>
            <h2 id="demo-title" className="mt-1 text-base font-extrabold text-white">
              You vs 🤖 WordBot Demo (60s)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit demo"
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/60 hover:bg-white/[0.1] hover:text-white",
              FOCUS_RING
            )}
          >
            ✕
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-xs font-bold text-[#7BFFC8] animate-pulse">
            Preparing your practice arena…
          </div>
        ) : loadError ? (
          <div className="mt-4 space-y-3 text-center">
            <p className="rounded-xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 p-3 text-xs text-[#FFB3BE]">
              {loadError}
            </p>
            <TactileButton onClick={onPromptSignIn}>Sign In Instead</TactileButton>
          </div>
        ) : match ? (
          ended ? (
            /* Demo Complete -> Conversion CTA */
            <div className="mt-4 space-y-4 text-center animate-pop-in">
              <div className="text-4xl">
                {match.playerScore > match.botScore
                  ? "🏆"
                  : match.playerScore < match.botScore
                  ? "🤖"
                  : "🤝"}
              </div>
              <div>
                <h3 className="text-xl font-black text-white">
                  {match.playerScore > match.botScore
                    ? "You Beat WordBot Demo!"
                    : match.playerScore < match.botScore
                    ? "WordBot Took This Round!"
                    : "Tie Match!"}
                </h3>
                <p className="mt-1 text-xs text-white/60">
                  Final Score:{" "}
                  <strong className="font-mono text-[#7BFFC8]">{match.playerScore}</strong> vs{" "}
                  <strong className="font-mono text-white">{match.botScore}</strong> ({match.words.length}{" "}
                  words)
                </p>
              </div>

              <div className="rounded-2xl border border-[#2EE59D]/30 bg-[#2EE59D]/10 p-3.5 text-left text-xs text-white/80">
                <p className="font-extrabold text-[#7BFFC8]">Unlock Full Arena (Free):</p>
                <ul className="mt-1.5 space-y-1 text-[11px] text-white/70">
                  <li>⚡ Live 1v1 Quick Match with real opponent keystrokes</li>
                  <li>🎯 Daily 60s Word Sprint &amp; Global Leaderboard</li>
                  <li>📊 Match Score Graphs, Ranks &amp; WordBot Titan mode</li>
                </ul>
              </div>

              <div className="space-y-2">
                <TactileButton onClick={onPromptSignIn}>
                  Sign In / Play Full Game →
                </TactileButton>
                <TactileButton variant="ghost" onClick={() => void startDemo()}>
                  Replay 60s Demo 🔄
                </TactileButton>
              </div>
            </div>
          ) : (
            /* Live Demo Match */
            <div className="mt-3 flex min-h-0 flex-1 flex-col">
              {/* Scoreboard Bar */}
              <div className="grid grid-cols-3 items-center rounded-2xl border border-white/10 bg-black/45 p-2.5 text-center">
                <div>
                  <p className="text-[10px] font-bold text-sky-300">YOU</p>
                  <p className="font-mono text-xl font-black text-white">{match.playerScore}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-white/45">Match</p>
                  <p className="font-mono text-sm font-black text-amber-300">
                    {matchRemainingSec}s
                  </p>
                  <p className="text-[10px] font-mono text-white/55">
                    Turn: {turnRemainingSec}s
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-[#7BFFC8]">BOT 🤖</p>
                  <p className="font-mono text-xl font-black text-white">{match.botScore}</p>
                </div>
              </div>

              {/* Word Chain */}
              <div className="mt-2.5 flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-black/35 p-3 space-y-2 min-h-[175px] max-h-[245px]">
                {match.words.length === 0 ? (
                  <p className="py-10 text-center text-xs text-white/45">
                    Your turn! Type any English word (3+ letters) to kick off.
                  </p>
                ) : (
                  match.words.map((w, idx) => (
                    <div
                      key={`${w.word}-${idx}`}
                      className={cx("flex", w.by === "player" ? "justify-end" : "justify-start")}
                    >
                      <span
                        className={cx(
                          "inline-flex items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs font-bold animate-pop-in",
                          w.by === "player"
                            ? "bg-sky-500/20 border border-sky-400/40 text-white"
                            : "bg-emerald-500/20 border border-emerald-400/35 text-emerald-100"
                        )}
                      >
                        <span>{w.word}</span>
                        <span className="font-mono text-[10px] text-[#7BFFC8]">+{w.score}</span>
                      </span>
                    </div>
                  ))
                )}
                {match.currentTurn === "bot" && (
                  <div className="flex justify-start">
                    <span className="rounded-2xl border border-dashed border-emerald-400/45 bg-emerald-950/70 px-3 py-1.5 text-xs font-semibold text-emerald-200 animate-pulse">
                      🤖 thinking…
                    </span>
                  </div>
                )}
                <div ref={chainEndRef} />
              </div>

              {wordError && (
                <p className="mt-2 rounded-xl border border-[#FF4D67]/40 bg-[#FF4D67]/15 px-3 py-1.5 text-center text-[11px] font-semibold text-[#FFB3BE]">
                  {wordError}
                </p>
              )}

              <form onSubmit={handleSubmitWord} className="mt-2.5 flex items-center gap-2">
                <WordTile
                  ch={match.requiredLetter || "★"}
                  lit={match.currentTurn === "player"}
                  className="!h-11 !w-10 !text-lg shrink-0"
                />
                <input
                  ref={inputRef}
                  type="text"
                  disabled={match.currentTurn !== "player" || submitting}
                  value={wordInput}
                  onChange={(e) => setWordInput(e.target.value.replace(/[^a-zA-Z]/g, "").toLowerCase())}
                  placeholder={
                    match.currentTurn === "bot"
                      ? "WordBot's turn…"
                      : match.requiredLetter
                      ? `Start with ${match.requiredLetter.toUpperCase()}…`
                      : "Any English word…"
                  }
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="send"
                  className="h-12 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/50 px-3 text-base font-bold text-white placeholder:text-white/30 focus:border-[#2EE59D] focus:outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={match.currentTurn !== "player" || submitting || !wordInput.trim()}
                  className="h-12 shrink-0 rounded-xl bg-[#2EE59D] px-4 text-sm font-black text-[#04140D] transition active:scale-95 disabled:opacity-45"
                >
                  Send
                </button>
              </form>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { useMemo, useRef, useState } from "react";
import type { WordEntry } from "../types/game";

export interface AnalysisPlayer {
  id: string;
  name: string;
  score: number;
  colorHex: string;
  isRightOrMe?: boolean;
}

interface MatchAnalysisChartProps {
  players: AnalysisPlayer[];
  words: WordEntry[];
  durationSeconds: number;
  endReason?: string | null;
  matchEndsAt?: number | null;
  mode?: "graph" | "breakdown" | "both";
}

interface TimelineStep {
  tSec: number;
  wordIndex: number;
  word: WordEntry | null;
  scores: Record<string, number>;
}

function formatAxisSec(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m}m` : `${m}m ${rem}s`;
}

function resolveWordPlayerId(entry: WordEntry, players: AnalysisPlayer[]): string {
  if (players.some((p) => p.id === entry.playerId)) return entry.playerId;
  const byName = players.find(
    (p) => p.name.trim().toLowerCase() === entry.playerName.trim().toLowerCase()
  );
  return byName?.id ?? entry.playerId;
}

export function MatchAnalysisChart({
  players,
  words,
  durationSeconds,
  endReason,
  matchEndsAt,
  mode = "graph",
}: MatchAnalysisChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

  const analysis = useMemo(() => {
    const safePlayers = players.slice(0, 4);
    const orderedWords = [...words].sort((a, b) => a.timestamp - b.timestamp);

    if (orderedWords.length === 0 || safePlayers.length === 0) {
      return null;
    }

    const firstTs = orderedWords[0]!.timestamp;
    const lastTs = orderedWords[orderedWords.length - 1]!.timestamp;

    const scheduledStart =
      typeof matchEndsAt === "number" && matchEndsAt > 0
        ? matchEndsAt - durationSeconds * 1000
        : firstTs - 3500;
    const startMs = Math.min(scheduledStart, firstTs - 1200);

    const isTimeoutEnd = endReason === "timeout";
    const rawEndMs = isTimeoutEnd
      ? Math.max(lastTs + 800, startMs + durationSeconds * 1000)
      : lastTs + 1200;
    const totalSec = Math.max(10, Math.round((rawEndMs - startMs) / 1000));

    const running: Record<string, number> = {};
    for (const p of safePlayers) running[p.id] = 0;

    const steps: TimelineStep[] = [
      {
        tSec: 0,
        wordIndex: -1,
        word: null,
        scores: { ...running },
      },
    ];

    // Per-player metrics
    const statsByPlayer: Record<
      string,
      {
        wordsCount: number;
        speedCount: number;
        longCount: number;
        totalChars: number;
        turnTimeSumSec: number;
        turnTimeCount: number;
      }
    > = {};
    for (const p of safePlayers) {
      statsByPlayer[p.id] = {
        wordsCount: 0,
        speedCount: 0,
        longCount: 0,
        totalChars: 0,
        turnTimeSumSec: 0,
        turnTimeCount: 0,
      };
    }

    let prevTurnTs = startMs;

    orderedWords.forEach((entry, idx) => {
      const pid = resolveWordPlayerId(entry, safePlayers);
      running[pid] = (running[pid] || 0) + (entry.score || 0);

      const tSec = Math.min(totalSec, Math.max(0.25, (entry.timestamp - startMs) / 1000));
      steps.push({
        tSec,
        wordIndex: idx,
        word: entry,
        scores: { ...running },
      });

      const stat = statsByPlayer[pid];
      if (stat) {
        stat.wordsCount += 1;
        if ((entry.speedBonus || 0) > 0) stat.speedCount += 1;
        if (entry.word.length >= 6) stat.longCount += 1;
        stat.totalChars += entry.word.length;

        const deltaSec = (entry.timestamp - prevTurnTs) / 1000;
        if (deltaSec > 0.1 && deltaSec <= 15) {
          stat.turnTimeSumSec += deltaSec;
          stat.turnTimeCount += 1;
        }
      }
      prevTurnTs = entry.timestamp;
    });

    // Final step aligns endpoints with official final player scores (includes any timeout bonuses)
    const finalScores: Record<string, number> = {};
    let maxScore = 10;
    for (const p of safePlayers) {
      finalScores[p.id] = Math.max(p.score || 0, running[p.id] || 0);
      if (finalScores[p.id]! > maxScore) maxScore = finalScores[p.id]!;
    }
    steps.push({
      tSec: totalSec,
      wordIndex: orderedWords.length - 1,
      word: orderedWords[orderedWords.length - 1] || null,
      scores: finalScores,
    });

    const yMax = Math.max(10, Math.ceil(maxScore / 10) * 10);

    return {
      safePlayers,
      orderedWords,
      steps,
      totalSec,
      yMax,
      statsByPlayer,
      startMs,
    };
  }, [players, words, durationSeconds, endReason, matchEndsAt]);

  if (!analysis) {
    return (
      <div className="rounded-2xl border border-white/10 bg-black/35 px-3 py-4 text-center text-xs text-white/45">
        Not enough words played yet for match analysis graph.
      </div>
    );
  }

  const { safePlayers, orderedWords, steps, totalSec, yMax, statsByPlayer, startMs } = analysis;

  // SVG coordinate system
  const W = 320;
  const H = 148;
  const PAD_L = 26;
  const PAD_R = 10;
  const PAD_T = 12;
  const PAD_B = 22;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const xOf = (tSec: number) => PAD_L + (Math.min(totalSec, Math.max(0, tSec)) / totalSec) * plotW;
  const yOf = (score: number) => PAD_T + plotH - (Math.min(yMax, Math.max(0, score)) / yMax) * plotH;

  // Build step-after SVG path per player
  const playerPaths = safePlayers.map((player) => {
    let d = `M ${xOf(0).toFixed(1)} ${yOf(0).toFixed(1)}`;
    let prevY = yOf(0);
    for (let i = 1; i < steps.length; i++) {
      const s = steps[i]!;
      const x = xOf(s.tSec);
      const y = yOf(s.scores[player.id] ?? 0);
      d += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
      prevY = y;
    }
    const endX = xOf(totalSec);
    const endY = yOf(steps[steps.length - 1]!.scores[player.id] ?? 0);
    const areaD = `${d} L ${endX.toFixed(1)} ${yOf(0).toFixed(1)} L ${xOf(0).toFixed(1)} ${yOf(0).toFixed(1)} Z`;
    return { player, d, areaD, endX, endY };
  });

  // Active scrubber step (defaults to final snapshot unless user drags/taps)
  const activeStepIdx =
    scrubIndex !== null ? Math.min(steps.length - 1, Math.max(0, scrubIndex)) : steps.length - 1;
  const activeStep = steps[activeStepIdx]!;
  const scrubX = xOf(activeStep.tSec);

  const handlePointerScrub = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const normX = ((clientX - rect.left) / rect.width) * W;
    const clampedX = Math.min(PAD_L + plotW, Math.max(PAD_L, normX));
    const targetSec = ((clampedX - PAD_L) / plotW) * totalSec;

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < steps.length; i++) {
      const dist = Math.abs(steps[i]!.tSec - targetSec);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setScrubIndex(bestIdx);
  };

  const yTicks = [0, Math.round(yMax / 2), yMax];
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(totalSec * f));

  const showGraph = mode === "graph" || mode === "both";
  const showBreakdown = mode === "breakdown" || mode === "both";

  const p1 = safePlayers[0]!;
  const p2 = safePlayers[1];
  const s1 = statsByPlayer[p1.id]!;
  const s2 = p2 ? statsByPlayer[p2.id]! : null;

  const avgLen1 = s1.wordsCount > 0 ? (s1.totalChars / s1.wordsCount).toFixed(1) : "0.0";
  const avgLen2 = s2 && s2.wordsCount > 0 ? (s2.totalChars / s2.wordsCount).toFixed(1) : "0.0";
  const pace1 = s1.turnTimeCount > 0 ? `${(s1.turnTimeSumSec / s1.turnTimeCount).toFixed(1)}s` : "—";
  const pace2 =
    s2 && s2.turnTimeCount > 0 ? `${(s2.turnTimeSumSec / s2.turnTimeCount).toFixed(1)}s` : "—";

  const leadPlayer = [...safePlayers].sort((a, b) => b.score - a.score)[0];

  return (
    <div className="space-y-3 text-left">
      {showGraph && (
        <div className="rounded-2xl border border-white/10 bg-black/45 p-3">
          {/* Interactive Scrubber Header Pill (Matics-style) */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {safePlayers.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] font-black text-white"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: p.colorHex }}
                  />
                  <span className="max-w-[74px] truncate font-sans font-semibold text-white/70 text-[10px]">
                    {p.name.replace(" 🤖", "")}
                  </span>
                  <span>{activeStep.scores[p.id] ?? 0}</span>
                </span>
              ))}
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-bold text-[#7BFFC8]">
              @{formatAxisSec(activeStep.tSec)}
            </span>
          </div>

          {/* Highlighted Word at Scrubber Position */}
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
            {activeStep.word ? (
              <span className="truncate font-semibold text-white/75">
                Word #{activeStep.wordIndex + 1}:{" "}
                <strong className="font-mono uppercase text-white">
                  {activeStep.word.word}
                </strong>{" "}
                <span className="text-[#7BFFC8]">
                  (+{activeStep.word.score}
                  {activeStep.word.speedBonus ? "⚡" : ""})
                </span>{" "}
                <span className="text-white/45">by {activeStep.word.playerName}</span>
              </span>
            ) : (
              <span className="text-white/45">Match Start • Drag or tap graph to inspect</span>
            )}
            {scrubIndex !== null && (
              <button
                type="button"
                onClick={() => setScrubIndex(null)}
                className="shrink-0 font-bold text-[#7BFFC8] hover:underline"
              >
                Reset
              </button>
            )}
          </div>

          {/* Interactive Stepped Score Progression SVG */}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="w-full touch-none select-none overflow-visible cursor-crosshair"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              handlePointerScrub(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pointerType === "touch") {
                handlePointerScrub(e.clientX);
              }
            }}
          >
            <defs>
              {safePlayers.map((p) => (
                <linearGradient key={`grad-${p.id}`} id={`grad-${p.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={p.colorHex} stopOpacity="0.22" />
                  <stop offset="100%" stopColor={p.colorHex} stopOpacity="0.0" />
                </linearGradient>
              ))}
            </defs>

            {/* Horizontal Grid Lines + Y Labels */}
            {yTicks.map((val) => {
              const y = yOf(val);
              return (
                <g key={`y-${val}`}>
                  <line
                    x1={PAD_L}
                    x2={W - PAD_R}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_L - 5}
                    y={y + 3}
                    textAnchor="end"
                    fill="rgba(255,255,255,0.4)"
                    fontSize="8.5"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Area Gradient Under Leading Player */}
            {playerPaths.map(
              ({ player, areaD }) =>
                player.id === leadPlayer?.id && (
                  <path key={`area-${player.id}`} d={areaD} fill={`url(#grad-${player.id})`} />
                )
            )}

            {/* Stepped Lines */}
            {playerPaths.map(({ player, d }) => (
              <path
                key={`line-${player.id}`}
                d={d}
                fill="none"
                stroke={player.colorHex}
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}

            {/* Vertical Scrubber Line + Active Intersection Dots */}
            <line
              x1={scrubX}
              x2={scrubX}
              y1={PAD_T}
              y2={PAD_T + plotH}
              stroke="rgba(255,255,255,0.4)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            {safePlayers.map((p) => {
              const score = activeStep.scores[p.id] ?? 0;
              return (
                <circle
                  key={`dot-${p.id}`}
                  cx={scrubX}
                  cy={yOf(score)}
                  r="3.8"
                  fill="#070B0A"
                  stroke={p.colorHex}
                  strokeWidth="2.2"
                />
              );
            })}

            {/* X-axis Time Ticks */}
            {xTicks.map((sec, idx) => (
              <text
                key={`x-${idx}`}
                x={xOf(sec)}
                y={H - 5}
                textAnchor={idx === 0 ? "start" : idx === xTicks.length - 1 ? "end" : "middle"}
                fill="rgba(255,255,255,0.4)"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="700"
              >
                {formatAxisSec(sec)}
              </text>
            ))}
          </svg>
        </div>
      )}

      {showBreakdown && (
        <>
          {/* Matics-Style Head-to-Head Comparison Metrics (2P) or Ranked Table (3P/4P) */}
          {safePlayers.length === 2 && s2 && p2 ? (
            <div className="space-y-2 rounded-2xl border border-white/10 bg-black/45 p-3">
              {[
                {
                  icon: "💬",
                  label: "Words",
                  v1: s1.wordsCount,
                  v2: s2.wordsCount,
                  n1: s1.wordsCount,
                  n2: s2.wordsCount,
                  accent: "text-white",
                },
                {
                  icon: "⚡",
                  label: "Speed (<5s)",
                  v1: s1.speedCount,
                  v2: s2.speedCount,
                  n1: s1.speedCount,
                  n2: s2.speedCount,
                  accent: "text-amber-300",
                },
                {
                  icon: "🔥",
                  label: "Long (6+)",
                  v1: s1.longCount,
                  v2: s2.longCount,
                  n1: s1.longCount,
                  n2: s2.longCount,
                  accent: "text-[#7BFFC8]",
                },
                {
                  icon: "📏",
                  label: "Avg Letters",
                  v1: avgLen1,
                  v2: avgLen2,
                  n1: Number(avgLen1),
                  n2: Number(avgLen2),
                  accent: "text-sky-300",
                },
                {
                  icon: "⏱",
                  label: "Avg Pace",
                  v1: pace1,
                  v2: pace2,
                  // Lower turn time is faster/better
                  n1: s1.turnTimeCount > 0 ? -(s1.turnTimeSumSec / s1.turnTimeCount) : -999,
                  n2: s2.turnTimeCount > 0 ? -(s2.turnTimeSumSec / s2.turnTimeCount) : -999,
                  accent: "text-violet-300",
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-1.5 text-xs"
                >
                  <span
                    className={`font-mono font-black ${
                      row.n1 > row.n2 ? "text-[#7BFFC8]" : "text-white/75"
                    }`}
                  >
                    {row.v1}
                    {row.n1 > row.n2 ? " ›" : ""}
                  </span>
                  <span className={`flex items-center gap-1.5 font-bold ${row.accent}`}>
                    <span>{row.icon}</span>
                    <span>{row.label}</span>
                  </span>
                  <span
                    className={`text-right font-mono font-black ${
                      row.n2 > row.n1 ? "text-[#7BFFC8]" : "text-white/75"
                    }`}
                  >
                    {row.n2 > row.n1 ? "‹ " : ""}
                    {row.v2}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1.5 rounded-2xl border border-white/10 bg-black/45 p-3">
              {safePlayers.map((p) => {
                const s = statsByPlayer[p.id]!;
                const avgL = s.wordsCount > 0 ? (s.totalChars / s.wordsCount).toFixed(1) : "0.0";
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="flex items-center gap-1.5 font-bold text-white truncate">
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: p.colorHex }} />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-white/75">
                      {s.wordsCount}w • {s.speedCount}⚡ • {s.longCount}🔥 • {avgL} avg
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Chronological Word Chain Replay */}
          <div className="rounded-2xl border border-white/10 bg-black/45 p-2.5">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-white/50">
              Word-by-Word Timeline ({orderedWords.length})
            </p>
            <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
              {orderedWords.map((w, i) => {
                const pid = resolveWordPlayerId(w, safePlayers);
                const owner = safePlayers.find((p) => p.id === pid);
                const atSec = Math.max(0, Math.round((w.timestamp - startMs) / 1000));
                return (
                  <div
                    key={`${w.word}-${i}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2 py-1 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: owner?.colorHex || "#94A3B8" }}
                      />
                      <span className="font-mono text-[10px] text-white/40">
                        {formatAxisSec(atSec)}
                      </span>
                      <span className="truncate font-mono font-bold uppercase text-white">
                        {w.word}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-bold text-[#7BFFC8]">
                      +{w.score}
                      {w.speedBonus ? "⚡" : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

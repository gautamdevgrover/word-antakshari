"use client";

import React, { useEffect, useState } from "react";
import { playChatPop, unlockAudio } from "../lib/sound";

const LETTER_POINTS: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
};

const EXAMPLE_CHAINS = [
  [
    { w: "APPLE", head: false, tail: true },
    { w: "ELEPHANT", head: true, tail: true },
    { w: "TIGER", head: true, tail: false },
  ],
  [
    { w: "MAGIC", head: false, tail: true },
    { w: "CLOUD", head: true, tail: true },
    { w: "DRAGON", head: true, tail: false },
  ],
  [
    { w: "SPARK", head: false, tail: true },
    { w: "KNIGHT", head: true, tail: true },
    { w: "TEMPO", head: true, tail: false },
  ],
  [
    { w: "ROYAL", head: false, tail: true },
    { w: "LEMON", head: true, tail: true },
    { w: "NEBULA", head: true, tail: false },
  ],
  [
    { w: "BRAIN", head: false, tail: true },
    { w: "NIGHT", head: true, tail: true },
    { w: "THUNDER", head: true, tail: false },
  ],
];

const AMBIENT_TILES = [
  { ch: "Q", pos: "left-[6%] top-[18%]", delay: "0s", duration: "16s", lit: false },
  { ch: "A", pos: "right-[8%] top-[14%]", delay: "-4s", duration: "14s", lit: true },
  { ch: "Z", pos: "left-[12%] bottom-[22%]", delay: "-8s", duration: "18s", lit: false },
  { ch: "K", pos: "right-[10%] bottom-[26%]", delay: "-3s", duration: "15s", lit: false },
  { ch: "E", pos: "left-[45%] top-[8%]", delay: "-6s", duration: "17s", lit: false },
  { ch: "X", pos: "right-[28%] bottom-[10%]", delay: "-10s", duration: "19s", lit: true },
];

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const FOCUS_RING =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#070B0A]";

export const GLASS_CARD =
  "rounded-3xl border border-white/10 bg-white/[0.04] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]";

export function WordTile({
  ch,
  lit = false,
  className,
  style,
}: {
  ch: string;
  lit?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const upper = ch.toUpperCase();
  const points = LETTER_POINTS[upper];
  return (
    <span
      aria-hidden="true"
      style={style}
      className={cx(
        "relative inline-flex h-9 w-8 select-none items-center justify-center rounded-[7px] text-[19px] font-bold leading-none transition-colors duration-200",
        lit
          ? "bg-[#2EE59D] text-[#04140D] shadow-[0_3px_0_#128457,0_0_20px_rgba(46,229,157,0.42)]"
          : "bg-[#EDE7D6] text-[#151A18] shadow-[0_3px_0_#8F8977]",
        className
      )}
    >
      {upper}
      {points !== undefined && (
        <span className="absolute bottom-[3px] right-[3px] font-mono text-[7px] font-bold opacity-60">
          {points}
        </span>
      )}
    </span>
  );
}

export function TactileButton({
  variant = "primary",
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost";
}) {
  const styles = {
    primary:
      "h-14 text-[17px] bg-gradient-to-b from-[#5CF5B8] to-[#22CF8B] text-[#03150E] shadow-[0_5px_0_#0E7A50,0_12px_28px_-8px_rgba(46,229,157,0.55),inset_0_1px_0_rgba(255,255,255,0.6)] active:translate-y-[4px] active:shadow-[0_1px_0_#0E7A50,inset_0_1px_0_rgba(255,255,255,0.4)] disabled:from-[#1A2421] disabled:to-[#151D1B] disabled:text-white/40 disabled:shadow-[0_5px_0_#0C1211] disabled:active:translate-y-0",
    ghost:
      "h-12 text-[14px] border border-white/10 bg-white/[0.05] text-white shadow-[0_3px_0_rgba(0,0,0,0.5)] hover:bg-white/[0.09] active:translate-y-[2px] active:shadow-none disabled:opacity-45",
  };
  return (
    <button
      type="button"
      className={cx(
        "flex w-full items-center justify-center gap-2 rounded-2xl font-bold transition disabled:cursor-not-allowed",
        styles[variant],
        FOCUS_RING,
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function ArcadeBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-[100dvh] overflow-x-clip bg-[#070B0A] font-sans text-white antialiased">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 animate-aurora-pulse bg-[radial-gradient(60%_40%_at_15%_0%,rgba(46,229,157,0.17),transparent_70%),radial-gradient(55%_40%_at_100%_35%,rgba(34,211,238,0.11),transparent_70%)]"
      />
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        {AMBIENT_TILES.map((item) => (
          <div
            key={item.ch}
            style={{ animationDelay: item.delay, animationDuration: item.duration }}
            className={cx("absolute animate-ambient-drift opacity-[0.045]", item.pos)}
          >
            <WordTile ch={item.ch} lit={item.lit} className="!h-11 !w-10 !text-[22px]" />
          </div>
        ))}
      </div>
      <div className="relative">{children}</div>
    </div>
  );
}

export function HeroBrand({ compact = false }: { compact?: boolean }) {
  const [litIndex, setLitIndex] = useState(3);
  const [chainIndex, setChainIndex] = useState(0);
  const [bouncedIdx, setBouncedIdx] = useState<number | null>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      setChainIndex((prev) => (prev + 1) % EXAMPLE_CHAINS.length);
      setLitIndex((prev) => (prev + 1) % 4);
    }, 3400);
    return () => clearInterval(interval);
  }, []);

  const handleTileTap = (idx: number) => {
    unlockAudio();
    playChatPop(true);
    setLitIndex(idx);
    setChainIndex((prev) => (prev + 1) % EXAMPLE_CHAINS.length);
    setBouncedIdx(idx);
    setTimeout(() => {
      setBouncedIdx((cur) => (cur === idx ? null : cur));
    }, 260);
  };

  const chain = EXAMPLE_CHAINS[chainIndex]!;
  const tileRotations = ["-rotate-3", "rotate-1", "-rotate-1", "rotate-3"];

  return (
    <div className={cx("flex flex-col items-center", !compact && "lg:items-start")}>
      <h1
        aria-label="Word Antakshari"
        className={cx("flex flex-col items-center gap-2.5", !compact && "lg:items-start")}
      >
        <span className="flex gap-1.5">
          {"WORD".split("").map((c, i) => (
            <button
              key={c + i}
              type="button"
              onClick={() => handleTileTap(i)}
              aria-label={`Highlight ${c} tile`}
              style={{ animationDelay: `${i * 0.25}s` }}
              className={cx(
                "animate-tile-float cursor-pointer rounded-[8px] transition-transform duration-150 hover:scale-110 active:scale-90 focus:outline-none",
                bouncedIdx === i && "scale-115 -translate-y-1.5"
              )}
            >
              <WordTile
                ch={c}
                lit={litIndex === i}
                className={cx(
                  compact ? "!h-11 !w-10 !text-[24px]" : "!h-12 !w-11 !text-[27px]",
                  tileRotations[i]
                )}
              />
            </button>
          ))}
        </span>
        <span
          aria-hidden="true"
          className={cx(
            "font-bold leading-none tracking-[-0.03em] text-white",
            compact ? "text-[34px]" : "text-[38px] lg:text-7xl"
          )}
        >
          Antakshari
        </span>
      </h1>

      <button
        type="button"
        onClick={() => {
          unlockAudio();
          playChatPop(true);
          setChainIndex((prev) => (prev + 1) % EXAMPLE_CHAINS.length);
        }}
        title="Tap to see another word chain"
        className={cx(
          "group mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-[12px] font-bold tracking-wide text-white/60 transition hover:border-[#2EE59D]/40 hover:bg-white/[0.06] active:scale-95",
          !compact && "lg:mt-7 lg:px-4 lg:py-1.5 lg:text-sm"
        )}
        aria-label={`Example chain: ${chain.map((x) => x.w).join(", ")}. Tap for next example.`}
      >
        <span key={chainIndex} className="inline-flex items-center gap-1.5 animate-tile-snap">
          {chain.map(({ w, head, tail }, i) => (
            <React.Fragment key={w}>
              {i > 0 && (
                <span aria-hidden="true" className="text-white/30">
                  →
                </span>
              )}
              <span aria-hidden="true">
                {w.split("").map((c, j) => {
                  const linked = (head && j === 0) || (tail && j === w.length - 1);
                  return (
                    <span
                      key={j}
                      className={cx(
                        linked && "rounded-[3px] bg-[#2EE59D]/20 px-[2px] text-[#7BFFC8]"
                      )}
                    >
                      {c}
                    </span>
                  );
                })}
              </span>
            </React.Fragment>
          ))}
        </span>
        <span
          aria-hidden="true"
          className="ml-0.5 text-[11px] text-white/30 transition group-hover:rotate-90 group-hover:text-[#7BFFC8]"
        >
          ↻
        </span>
      </button>
    </div>
  );
}

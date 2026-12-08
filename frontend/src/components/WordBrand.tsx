"use client";

import React from "react";

const LETTER_POINTS: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
};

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
}: {
  ch: string;
  lit?: boolean;
  className?: string;
}) {
  const upper = ch.toUpperCase();
  const points = LETTER_POINTS[upper];
  return (
    <span
      aria-hidden="true"
      className={cx(
        "relative inline-flex h-9 w-8 select-none items-center justify-center rounded-[7px] text-[19px] font-bold leading-none",
        lit
          ? "bg-[#2EE59D] text-[#04140D] shadow-[0_3px_0_#128457,0_0_18px_rgba(46,229,157,0.35)]"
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
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(60%_40%_at_15%_0%,rgba(46,229,157,0.16),transparent_70%),radial-gradient(55%_40%_at_100%_35%,rgba(34,211,238,0.10),transparent_70%)]"
      />
      <div className="relative">{children}</div>
    </div>
  );
}

export function HeroBrand({ compact = false }: { compact?: boolean }) {
  const chain = [
    { w: "APPLE", head: false, tail: true },
    { w: "ELEPHANT", head: true, tail: true },
    { w: "TIGER", head: true, tail: false },
  ];
  const tileRotations = ["-rotate-3", "rotate-1", "-rotate-1", "rotate-3"];

  return (
    <div className={cx("flex flex-col items-center", !compact && "lg:items-start")}>
      <h1
        aria-label="Word Antakshari"
        className={cx("flex flex-col items-center gap-2.5", !compact && "lg:items-start")}
      >
        <span aria-hidden="true" className="flex gap-1.5">
          {"WORD".split("").map((c, i) => (
            <WordTile
              key={c + i}
              ch={c}
              lit={i === 3}
              className={cx(
                compact ? "!h-11 !w-10 !text-[24px]" : "!h-12 !w-11 !text-[27px]",
                tileRotations[i]
              )}
            />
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
      <p
        className={cx(
          "mt-3.5 flex items-center gap-1.5 font-mono text-[12px] font-bold tracking-wide text-white/55",
          !compact && "lg:mt-8 lg:text-base"
        )}
        aria-label="Example chain: apple, elephant, tiger"
      >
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
      </p>
    </div>
  );
}

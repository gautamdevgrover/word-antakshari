"use client";

import { FOCUS_RING, TactileButton, WordTile, cx } from "./WordBrand";

interface RulesModalProps {
  onClose: () => void;
}

export function RulesModal({ onClose }: RulesModalProps) {
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-title"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/15 bg-[#0D1513] p-5 text-white shadow-2xl sm:rounded-3xl animate-pop-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="rules-title" className="text-lg font-extrabold text-white">
              ❓ How to Play Word Antakshari
            </h2>
            <p className="mt-0.5 text-xs text-white/55">
              Think fast, chain smart, outscore your rival!
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/60 hover:bg-white/[0.1] hover:text-white",
              FOCUS_RING
            )}
          >
            ✕
          </button>
        </div>

        {/* Example Chain */}
        <div className="mt-4 rounded-2xl border border-white/10 bg-black/40 p-3.5 text-center">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/45">
            Core Chain Rule
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 text-xs font-extrabold">
            <span className="rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-1.5">
              APPL<span className="text-[#7BFFC8]">E</span>
            </span>
            <span className="text-white/40">→</span>
            <span className="rounded-xl border border-[#2EE59D]/45 bg-[#2EE59D]/15 px-2.5 py-1.5">
              <span className="text-[#7BFFC8]">E</span>LEPHAN
              <span className="text-amber-300">T</span>
            </span>
            <span className="text-white/40">→</span>
            <span className="rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-1.5">
              <span className="text-amber-300">T</span>IGER
            </span>
          </div>
          <p className="mt-2 text-[11px] text-white/60">
            Every word must start with the <strong className="text-[#7BFFC8]">last letter</strong>{" "}
            of the previous word (min 3 English letters, no repeats in a match).
          </p>
        </div>

        {/* Rules Breakdown */}
        <div className="mt-3 space-y-2 text-xs">
          <div className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <WordTile ch="11" className="!h-8 !w-8 !text-xs shrink-0" lit />
            <div>
              <p className="font-bold text-white">11-Second Turn Clock</p>
              <p className="mt-0.5 text-white/60">
                Miss your 11s turn and your opponent earns{" "}
                <strong className="text-amber-300">+5 bonus points</strong>, resetting to any word.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-base">
              ⚡
            </span>
            <div>
              <p className="font-bold text-white">Scoring &amp; Speed Bonus</p>
              <p className="mt-0.5 text-white/60">
                <strong>1 pt per letter</strong> + <strong>+2 pts</strong> for 6+ letter words. In PvP
                &amp; Daily Sprint, submit within <strong>5s</strong> for{" "}
                <strong className="text-[#7BFFC8]">+4 Speed Bonus</strong>!
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-400/20 text-base">
              🎯
            </span>
            <div>
              <p className="font-bold text-white">Modes &amp; Ranks</p>
              <p className="mt-0.5 text-white/60">
                Play <strong>60s Daily Sprint</strong>, <strong>1v1 Quick Match</strong>,{" "}
                <strong>2–4P Private Rooms</strong>, or <strong>Solo vs WordBot</strong> (Chill →
                Titan). Climb from 🌱 Rookie to 👑 Grandmaster!
              </p>
            </div>
          </div>
        </div>

        <TactileButton onClick={onClose} className="mt-4">
          Got it — Let&apos;s Play!
        </TactileButton>
      </div>
    </div>
  );
}

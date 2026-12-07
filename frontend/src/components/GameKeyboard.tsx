"use client";

import { useEffect, useRef, useState } from "react";

const ROW_1 = ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"];
const ROW_2 = ["a", "s", "d", "f", "g", "h", "j", "k", "l"];
const ROW_3 = ["z", "x", "c", "v", "b", "n", "m"];

interface GameKeyboardProps {
  disabled: boolean;
  canSend: boolean;
  highlightLetter: string | null;
  onKey: (letter: string) => void;
  onBackspace: () => void;
  onSend: () => void;
}

export function GameKeyboard({
  disabled,
  canSend,
  highlightLetter,
  onKey,
  onBackspace,
  onSend,
}: GameKeyboardProps) {
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearBackspaceTimers = () => {
    if (repeatDelayRef.current) {
      clearTimeout(repeatDelayRef.current);
      repeatDelayRef.current = null;
    }
    if (repeatIntervalRef.current) {
      clearInterval(repeatIntervalRef.current);
      repeatIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      clearBackspaceTimers();
    };
  }, []);

  const flashKey = (k: string) => {
    setPressedKey(k);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      setPressedKey((cur) => (cur === k ? null : cur));
    }, 95);
  };

  const renderLetterKey = (letter: string) => {
    const isPressed = pressedKey === letter;
    const isHinted = !disabled && highlightLetter?.toLowerCase() === letter;
    return (
      <button
        key={letter}
        type="button"
        disabled={disabled}
        onPointerDown={(e) => {
          e.preventDefault();
          if (disabled) return;
          flashKey(letter);
          onKey(letter);
        }}
        className={`flex h-11 flex-1 items-center justify-center rounded-lg text-[17px] font-bold uppercase shadow-xs select-none touch-manipulation transition-transform duration-75 ${
          isPressed
            ? "scale-95 bg-sky-500 text-white"
            : isHinted
            ? "bg-neutral-700 text-sky-300 ring-1 ring-sky-400/70"
            : "bg-neutral-800 text-white active:bg-neutral-700"
        } disabled:opacity-40`}
      >
        {letter}
      </button>
    );
  };

  return (
    <div
      onPointerDown={(e) => e.preventDefault()}
      className="mt-1.5 select-none space-y-1.5 pb-[env(safe-area-inset-bottom)]"
    >
      {/* Row 1: Q - P */}
      <div className="flex items-center gap-1">{ROW_1.map(renderLetterKey)}</div>

      {/* Row 2: A - L */}
      <div className="flex items-center gap-1 px-4">{ROW_2.map(renderLetterKey)}</div>

      {/* Row 3: Backspace + Z - M + Send */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={disabled}
          aria-label="Backspace"
          onPointerDown={(e) => {
            e.preventDefault();
            if (disabled) return;
            flashKey("backspace");
            onBackspace();
            clearBackspaceTimers();
            repeatDelayRef.current = setTimeout(() => {
              repeatIntervalRef.current = setInterval(() => {
                onBackspace();
              }, 70);
            }, 340);
          }}
          onPointerUp={clearBackspaceTimers}
          onPointerCancel={clearBackspaceTimers}
          onPointerLeave={clearBackspaceTimers}
          className={`flex h-11 w-[13%] min-w-[42px] items-center justify-center rounded-lg text-base font-bold shadow-xs select-none touch-manipulation transition-transform duration-75 ${
            pressedKey === "backspace"
              ? "scale-95 bg-rose-500 text-white"
              : "bg-neutral-700 text-neutral-100"
          } disabled:opacity-40`}
        >
          ⌫
        </button>

        {ROW_3.map(renderLetterKey)}

        <button
          type="button"
          disabled={disabled || !canSend}
          aria-label="Send Word"
          onPointerDown={(e) => {
            e.preventDefault();
            if (disabled || !canSend) return;
            flashKey("send");
            onSend();
          }}
          className={`flex h-11 w-[14%] min-w-[46px] items-center justify-center rounded-lg text-base font-black shadow-xs select-none touch-manipulation transition-all duration-75 ${
            canSend && !disabled
              ? "bg-[#0ea5e9] text-white active:scale-95"
              : "bg-neutral-800 text-neutral-500"
          } disabled:opacity-45`}
        >
          ➤
        </button>
      </div>
    </div>
  );
}

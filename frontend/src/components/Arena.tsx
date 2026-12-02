"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { Player, RoomState } from "../types/game";

interface ArenaProps {
  roomState: RoomState;
  currentPlayer: Player;
  rejectedReason: string | null;
  onSubmitWord: (word: string) => void;
  onReadyNextRound: () => void;
  onClearRejectedReason: () => void;
}

export function Arena({
  roomState,
  currentPlayer,
  rejectedReason,
  onSubmitWord,
  onReadyNextRound,
  onClearRejectedReason,
}: ArenaProps) {
  const [wordInput, setWordInput] = useState("");
  const [caretPos, setCaretPos] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [timeLeft, setTimeLeft] = useState<number>(roomState.turnDurationSeconds);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const chatContainerRef = useRef<HTMLElement>(null);
  const visibleTextRef = useRef<HTMLDivElement>(null);
  const prevChainLenRef = useRef(roomState.wordChain.length);
  const prevRoundRef = useRef(roomState.currentRound);

  const isMyTurn = roomState.currentTurnPlayerId === currentPlayer.id;
  const opponent = roomState.players.find((p) => p.id !== currentPlayer.id);

  const scrollChatToBottom = useCallback((smooth: boolean) => {
    const el = chatContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  // Lock Arena height to mobile visualViewport so the header never scrolls off-screen when keyboard is open
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const syncViewport = () => {
      setViewportHeight(vv.height);
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      requestAnimationFrame(() => scrollChatToBottom(false));
    };

    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
    return () => {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
    };
  }, [scrollChatToBottom]);

  // Clear input as soon as a word is accepted or round advances, without touching keyboard focus
  useEffect(() => {
    const chainGrew = roomState.wordChain.length > prevChainLenRef.current;
    const roundChanged = roomState.currentRound !== prevRoundRef.current;

    prevChainLenRef.current = roomState.wordChain.length;
    prevRoundRef.current = roomState.currentRound;

    if (chainGrew || roundChanged) {
      setWordInput("");
      setCaretPos(0);
      onClearRejectedReason();
    }
  }, [roomState.wordChain.length, roomState.currentRound, onClearRejectedReason]);

  // Scroll chat to newest bubble smoothly when words or turn change
  useEffect(() => {
    scrollChatToBottom(true);
  }, [roomState.wordChain.length, isMyTurn, scrollChatToBottom]);

  // Keep visible text scrolled so caret remains visible on long words
  useEffect(() => {
    const el = visibleTextRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [wordInput, caretPos]);

  // Real-time countdown timer sync
  useEffect(() => {
    if (!roomState.turnExpiresAt) {
      setTimeLeft(0);
      return;
    }

    const updateRemaining = () => {
      const remainingMs = roomState.turnExpiresAt! - Date.now();
      const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
      setTimeLeft(seconds);
    };

    updateRemaining();
    const interval = setInterval(updateRemaining, 100);
    return () => clearInterval(interval);
  }, [roomState.turnExpiresAt]);

  const submitCurrentWord = useCallback(() => {
    if (!isMyTurn || !wordInput.trim()) return;
    onSubmitWord(wordInput.trim());
  }, [isMyTurn, wordInput, onSubmitWord]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isMyTurn) {
      return;
    }
    const raw = e.target.value;
    const rawCaret = e.target.selectionStart ?? raw.length;
    const sanitizedBeforeCaret = raw.slice(0, rawCaret).replace(/[^a-zA-Z]/g, "");
    const sanitized = raw.replace(/[^a-zA-Z]/g, "").toLowerCase();

    setWordInput(sanitized);
    setCaretPos(Math.min(sanitized.length, sanitizedBeforeCaret.length));
    if (rejectedReason) onClearRejectedReason();
  };

  const syncCaretFromInput = (el: HTMLInputElement) => {
    const pos = el.selectionStart ?? wordInput.length;
    setCaretPos(Math.min(wordInput.length, pos));
  };

  const maxTime = roomState.turnDurationSeconds || 45;
  const timerPercent = Math.min(100, Math.max(0, (timeLeft / maxTime) * 100));

  const requiredLetter = roomState.requiredLetter
    ? roomState.requiredLetter.toUpperCase()
    : roomState.lastWord
    ? roomState.lastWord[roomState.lastWord.length - 1]?.toUpperCase() || ""
    : "";

  const inputPlaceholder =
    roomState.status !== "active"
      ? "Round complete..."
      : isMyTurn
      ? requiredLetter
        ? `Type a word start with ${requiredLetter}`
        : "Type any word to start..."
      : `Waiting for ${opponent?.name || "Opponent"}...`;

  const targetWins = roomState.targetWins || 2;
  const latestRound = roomState.roundHistory[roomState.roundHistory.length - 1];
  const didIWinRound = latestRound?.winnerId === currentPlayer.id;
  const readyIds = roomState.readyPlayerIds ?? [];
  const amIReady = readyIds.includes(currentPlayer.id);
  const isOpponentReady = opponent ? readyIds.includes(opponent.id) : false;

  return (
    <div
      className="fixed inset-x-0 top-0 flex w-full flex-col bg-neutral-950 select-none overflow-hidden"
      style={{ height: viewportHeight ? `${viewportHeight}px` : "100dvh" }}
    >
      {/* 1. TOP HEADER (Dark bar with circular timer, round stars, and scores) */}
      <header className="relative bg-black px-3 py-2 text-white z-20 flex items-center justify-between gap-2 shadow-md shrink-0">
        {/* Left: Circular Countdown Timer + Round indicator */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="relative flex h-10 w-10 items-center justify-center">
            <svg className="h-10 w-10 -rotate-90 transform" viewBox="0 0 36 36">
              <path
                className="text-neutral-800"
                strokeWidth="3.5"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className={`transition-all duration-200 ease-linear ${
                  timeLeft <= 4 ? "text-rose-500 animate-pulse" : "text-sky-400"
                }`}
                strokeDasharray={`${Math.round(timerPercent)}, 100`}
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <span
              className={`absolute font-mono text-xs font-black ${
                timeLeft <= 4 ? "text-rose-400" : "text-sky-300"
              }`}
            >
              {Math.round(timerPercent)}%
            </span>
          </div>
          <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
            R{roomState.currentRound}/{roomState.totalRounds}
          </span>
        </div>

        {/* Center: Match Round Wins (You vs Opponent) */}
        <div className="flex items-center gap-1.5 shrink-0 rounded-full border border-white/10 bg-neutral-900/90 px-2.5 py-1">
          <div className="flex items-center gap-0.5" title="Your round wins">
            {Array.from({ length: targetWins }).map((_, i) => (
              <span
                key={`me-${i}`}
                className={`text-sm transition-transform ${
                  i < currentPlayer.roundsWon
                    ? "scale-110 text-sky-400 drop-shadow-[0_0_6px_rgba(56,189,248,0.8)]"
                    : "text-neutral-700"
                }`}
              >
                ★
              </span>
            ))}
          </div>
          <span className="text-[10px] font-black tracking-wider text-neutral-500">VS</span>
          <div className="flex items-center gap-0.5" title="Opponent round wins">
            {Array.from({ length: targetWins }).map((_, i) => (
              <span
                key={`opp-${i}`}
                className={`text-sm transition-transform ${
                  i < (opponent?.roundsWon || 0)
                    ? "scale-110 text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.8)]"
                    : "text-neutral-700"
                }`}
              >
                ★
              </span>
            ))}
          </div>
        </div>

        {/* Right: Word Points (only player name truncates; score never truncates) */}
        <div className="flex flex-col items-end min-w-0 flex-1 max-w-[145px] sm:max-w-[180px]">
          <div className="flex items-center justify-end gap-1 w-full text-xs leading-tight">
            <span className="truncate font-semibold text-sky-300">You</span>
            <span className="shrink-0 font-mono font-black text-sky-400">
              {currentPlayer.score}
            </span>
            <span className="shrink-0 text-[10px] text-neutral-500">pts</span>
          </div>
          <div className="mt-0.5 flex items-center justify-end gap-1 w-full text-[11px] leading-tight">
            <span className="truncate font-medium text-emerald-300">
              {opponent?.name || "Opp"}
            </span>
            <span className="shrink-0 font-mono font-black text-emerald-400">
              {opponent?.score || 0}
            </span>
            <span className="shrink-0 text-[10px] text-neutral-500">pts</span>
          </div>
        </div>

        {/* Thin Linear Progress Bar below header */}
        <div className="absolute bottom-0 left-0 h-[3px] w-full bg-neutral-900">
          <div
            className={`h-full transition-all duration-150 ease-linear ${
              timeLeft <= 4 ? "bg-rose-500" : "bg-amber-400"
            }`}
            style={{ width: `${timerPercent}%` }}
          />
        </div>
      </header>

      {/* 2. CHAT STREAM (Honeycomb hexagon background) */}
      <main
        ref={chatContainerRef}
        className="honeycomb-bg flex-1 overflow-y-auto overscroll-contain px-4 py-5 space-y-4"
      >
        {roomState.wordChain.length === 0 ? (
          <div className="my-auto flex flex-col items-center justify-center text-center py-12 opacity-85">
            <div className="rounded-2xl bg-white/90 px-4 py-3 shadow-xs border border-neutral-200">
              <p className="text-xs font-bold text-neutral-700 uppercase tracking-wider">
                Round {roomState.currentRound} Started!
              </p>
              <p className="mt-1 text-sm text-neutral-600">
                {isMyTurn
                  ? "You lead this round! Send any valid word."
                  : `Waiting for ${opponent?.name || "opponent"} to start.`}
              </p>
            </div>
          </div>
        ) : (
          roomState.wordChain.map((entry, index) => {
            const isMe = entry.playerId === currentPlayer.id;

            if (isMe) {
              return (
                <div key={index} className="flex items-center justify-end gap-2.5">
                  <div className="flex flex-col items-end max-w-[75%]">
                    <div className="relative rounded-2xl bg-[#0284c7] px-4 py-2.5 text-base font-semibold text-white shadow-sm break-words max-w-full">
                      {entry.word}
                      <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-l-[8px] border-l-[#0284c7]" />
                    </div>
                    <span className="mt-0.5 text-[10px] font-bold text-neutral-500 mr-2">
                      +{entry.score} pts
                    </span>
                  </div>

                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-sky-500 bg-sky-100 shadow-xs">
                    <svg className="h-6 w-6 text-sky-700" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                    </svg>
                  </div>
                </div>
              );
            }

            return (
              <div key={index} className="flex items-center justify-start gap-2.5">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-emerald-100 shadow-xs">
                  <svg className="h-6 w-6 text-emerald-700" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
                  </svg>
                </div>

                <div className="flex flex-col items-start max-w-[75%]">
                  <div className="relative rounded-2xl bg-[#059669] px-4 py-2.5 text-base font-semibold text-white shadow-sm break-words max-w-full">
                    {entry.word}
                    <span className="absolute -left-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-r-[8px] border-r-[#059669]" />
                  </div>
                  <span className="mt-0.5 text-[10px] font-bold text-neutral-500 ml-2">
                    +{entry.score} pts
                  </span>
                </div>
              </div>
            );
          })
        )}

        {/* Typing indicator when it's opponent's turn */}
        {roomState.status === "active" && !isMyTurn && (
          <div className="flex items-center gap-2.5 pt-1 animate-pulse">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-emerald-100 shadow-xs">
              <svg className="h-6 w-6 text-emerald-700" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
              </svg>
            </div>
            <div className="relative rounded-2xl bg-[#059669]/90 px-4 py-3 text-white shadow-sm">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce"></span>
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.2s]"></span>
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-bounce [animation-delay:0.4s]"></span>
              </span>
              <span className="absolute -left-1.5 top-1/2 -translate-y-1/2 h-0 w-0 border-y-[6px] border-y-transparent border-r-[8px] border-r-[#059669]/90" />
            </div>
          </div>
        )}
      </main>

      {/* 3. BOTTOM INPUT BAR (No <form>, always enabled input so mobile keyboard never flickers, type="password" overlay suppresses mobile word suggestions) */}
      <footer className="relative bg-black px-3 py-2 sm:py-3 shadow-2xl border-t border-neutral-900 z-30 shrink-0">
        {rejectedReason && (
          <div className="absolute -top-11 left-4 right-4 rounded-xl bg-rose-600 px-3 py-2 text-center text-xs font-bold text-white shadow-lg animate-shake">
            ⚠️ {rejectedReason}
          </div>
        )}

        <div className="flex items-center gap-2.5">
          {/* Starting Letter Badge on Left */}
          <div
            className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg shadow-xs transition-colors ${
              isMyTurn ? "bg-neutral-800 text-white" : "bg-neutral-900 text-neutral-500"
            }`}
          >
            <span className="font-serif text-2xl font-black tracking-tight">
              {requiredLetter || "★"}
            </span>
          </div>

          {/* Input Container: visible word layer + transparent password input overlay */}
          <div
            onClick={() => inputRef.current?.focus()}
            className={`relative flex flex-1 items-center rounded-md px-3.5 py-2.5 shadow-inner min-h-[44px] cursor-text overflow-hidden transition-colors ${
              isMyTurn ? "bg-white" : "bg-neutral-100"
            }`}
          >
            {/* Visible Text / Placeholder */}
            <div
              ref={visibleTextRef}
              className="pointer-events-none flex items-center w-full overflow-x-auto whitespace-nowrap text-base font-medium select-none"
            >
              {wordInput ? (
                <span className="text-neutral-950 flex items-center">
                  <span>{wordInput.slice(0, caretPos)}</span>
                  {isFocused && (
                    <span className="inline-block w-[2px] h-5 bg-[#0284c7] animate-pulse" />
                  )}
                  <span>{wordInput.slice(caretPos)}</span>
                </span>
              ) : (
                <span className="text-neutral-400 truncate flex items-center">
                  {isFocused && isMyTurn && (
                    <span className="inline-block w-[2px] h-5 bg-[#0284c7] mr-[1px] animate-pulse" />
                  )}
                  <span>{inputPlaceholder}</span>
                </span>
              )}
            </div>

            {/*
              Using type="password" with transparent text disables mobile OS keyboard
              predictive text, spellcheck, and word-suggestion bars on Android/iOS,
              while keeping the input continuously enabled so the keyboard never
              disappears or jumps between turns.
            */}
            <input
              ref={inputRef}
              type="password"
              name="word_chain_entry"
              value={wordInput}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onChange={handleInputChange}
              onSelect={(e) => syncCaretFromInput(e.currentTarget)}
              onKeyUp={(e) => syncCaretFromInput(e.currentTarget)}
              onClick={(e) => syncCaretFromInput(e.currentTarget)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitCurrentWord();
                }
              }}
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
              aria-label={inputPlaceholder}
              style={{ WebkitTextFillColor: "transparent" }}
              className="absolute inset-0 h-full w-full bg-transparent text-transparent caret-transparent text-base focus:outline-none cursor-text"
            />
          </div>

          {/* Send Button: keeps input focused on tap so mobile keyboard stays open */}
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submitCurrentWord}
            disabled={!isMyTurn || !wordInput.trim()}
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#0ea5e9] text-white shadow-md transition active:scale-90 disabled:opacity-40 hover:bg-[#0284c7]"
            aria-label="Send Word"
          >
            <svg
              className="h-5 w-5 transform translate-x-0.5 -rotate-45"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
            </svg>
          </button>
        </div>
      </footer>

      {/* 4. ROUND WINNER OVERLAY (Waits for both players to click Ready) */}
      {roomState.status === "round_over" && latestRound && (
        <div
          role="dialog"
          aria-modal="true"
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-xs rounded-3xl border border-white/15 bg-neutral-900 p-5 text-center text-white shadow-2xl">
            <div className="text-4xl">{didIWinRound ? "🏆" : "⏳"}</div>
            <p className="mt-2 text-xs font-bold tracking-widest text-amber-400 uppercase">
              Round {latestRound.roundNumber} Complete
            </p>
            <h2 className="mt-1 text-xl font-black">
              {didIWinRound ? "You Won This Round!" : `${latestRound.winnerName} Won!`}
            </h2>
            <p className="mt-1 text-xs text-neutral-300">{latestRound.reason}</p>

            {/* Current Match Scoreboard (Rounds + Word Points) */}
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-black/50 p-3">
              <div>
                <p className="truncate text-[11px] font-bold text-sky-400">
                  {currentPlayer.name} (You)
                </p>
                <p className="mt-0.5 font-mono text-xl font-black">
                  {currentPlayer.roundsWon} <span className="text-xs font-normal text-neutral-400">/ {targetWins} ★</span>
                </p>
                <p className="font-mono text-[11px] text-neutral-400">{currentPlayer.score} word pts</p>
              </div>
              <div className="border-l border-white/10">
                <p className="truncate text-[11px] font-bold text-emerald-400">
                  {opponent?.name || "Opponent"}
                </p>
                <p className="mt-0.5 font-mono text-xl font-black">
                  {opponent?.roundsWon || 0} <span className="text-xs font-normal text-neutral-400">/ {targetWins} ★</span>
                </p>
                <p className="font-mono text-[11px] text-neutral-400">{opponent?.score || 0} word pts</p>
              </div>
            </div>

            {/* Ready Status & Button */}
            <div className="mt-4 space-y-2.5">
              {isOpponentReady && !amIReady && (
                <p className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
                  ✓ {opponent?.name || "Opponent"} is ready!
                </p>
              )}

              {amIReady ? (
                <div className="flex w-full items-center justify-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/15 py-3 text-sm font-bold text-sky-300">
                  <span className="h-2 w-2 rounded-full bg-sky-400 animate-ping" />
                  Waiting for {opponent?.name || "Opponent"}...
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onReadyNextRound}
                  className="w-full rounded-2xl bg-[#0ea5e9] py-3.5 text-sm font-black tracking-wide text-white shadow-lg transition active:scale-95 hover:bg-[#0284c7]"
                >
                  Ready for Round {roomState.currentRound + 1} →
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

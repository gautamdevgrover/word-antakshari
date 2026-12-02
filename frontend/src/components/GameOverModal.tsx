"use client";

import type { Player, RoomState } from "../types/game";

interface GameOverModalProps {
  roomState: RoomState;
  currentPlayer: Player;
  onRematch: () => void;
  onLeaveRoom: () => void;
}

export function GameOverModal({
  roomState,
  currentPlayer,
  onRematch,
  onLeaveRoom,
}: GameOverModalProps) {
  const opponent = roomState.players.find((p) => p.id !== currentPlayer.id);
  const myWins = currentPlayer.roundsWon || 0;
  const oppWins = opponent?.roundsWon || 0;

  let winnerPlayer: Player | null = null;
  let wonByTiebreak = false;

  if (myWins > oppWins) {
    winnerPlayer = currentPlayer;
  } else if (oppWins > myWins) {
    winnerPlayer = opponent || null;
  } else if (currentPlayer.score > (opponent?.score || 0)) {
    winnerPlayer = currentPlayer;
    wonByTiebreak = true;
  } else if ((opponent?.score || 0) > currentPlayer.score) {
    winnerPlayer = opponent || null;
    wonByTiebreak = true;
  }

  const isWinner = winnerPlayer?.id === currentPlayer.id;
  const winnerRounds = Math.max(myWins, oppWins);
  const loserRounds = Math.min(myWins, oppWins);

  const summaryText = wonByTiebreak
    ? `Tied ${myWins}–${oppWins} in rounds • Won on total word points`
    : `Won Best of ${roomState.totalRounds} (${winnerRounds}–${loserRounds} in rounds)`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-neutral-900 p-5 text-center text-white shadow-2xl max-h-[92dvh] overflow-y-auto">
        {/* Celebration Banner */}
        <div className="text-5xl">{isWinner ? "🏆" : "👏"}</div>
        <h2 className="mt-2.5 text-2xl font-black">
          {winnerPlayer
            ? isWinner
              ? "You Won the Match!"
              : `${winnerPlayer.name} Won!`
            : "Match Tied!"}
        </h2>
        <p className="mt-1 text-xs font-semibold text-amber-400">{summaryText}</p>

        {/* Primary Scoreboard: Rounds Won (Hero) + Word Points (Secondary) */}
        <div className="my-4 grid grid-cols-2 gap-2.5">
          {/* Current Player Card */}
          <div
            className={`rounded-2xl p-3 border ${
              isWinner
                ? "border-amber-400/70 bg-sky-500/15"
                : "border-white/10 bg-black/40"
            }`}
          >
            <div className="flex items-center justify-center gap-1">
              <span className="truncate text-xs font-bold text-sky-400">
                {currentPlayer.name} (You)
              </span>
            </div>
            {isWinner && (
              <span className="mt-1 inline-block rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-black tracking-wider text-amber-300 uppercase">
                Winner
              </span>
            )}
            <div className="mt-2">
              <p className="font-mono text-3xl font-black text-white">
                {myWins} <span className="text-base text-amber-400">★</span>
              </p>
              <p className="text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                {myWins === 1 ? "Round Won" : "Rounds Won"}
              </p>
            </div>
            <div className="mt-2 border-t border-white/10 pt-1.5">
              <p className="font-mono text-xs font-bold text-neutral-300">
                {currentPlayer.score} word pts
              </p>
            </div>
          </div>

          {/* Opponent Card */}
          <div
            className={`rounded-2xl p-3 border ${
              winnerPlayer?.id === opponent?.id
                ? "border-amber-400/70 bg-emerald-500/15"
                : "border-white/10 bg-black/40"
            }`}
          >
            <div className="flex items-center justify-center gap-1">
              <span className="truncate text-xs font-bold text-emerald-400">
                {opponent?.name || "Opponent"}
              </span>
            </div>
            {winnerPlayer?.id === opponent?.id && (
              <span className="mt-1 inline-block rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-black tracking-wider text-amber-300 uppercase">
                Winner
              </span>
            )}
            <div className="mt-2">
              <p className="font-mono text-3xl font-black text-white">
                {oppWins} <span className="text-base text-amber-400">★</span>
              </p>
              <p className="text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                {oppWins === 1 ? "Round Won" : "Rounds Won"}
              </p>
            </div>
            <div className="mt-2 border-t border-white/10 pt-1.5">
              <p className="font-mono text-xs font-bold text-neutral-300">
                {opponent?.score || 0} word pts
              </p>
            </div>
          </div>
        </div>

        {/* Round-by-Round Recap with Reasons */}
        {roomState.roundHistory.length > 0 && (
          <div className="mb-4 text-left text-xs">
            <p className="mb-1.5 font-bold tracking-wider text-neutral-400 uppercase text-[10px]">
              Match Rounds Breakdown
            </p>
            <div className="space-y-1.5 rounded-2xl border border-white/10 bg-black/40 p-2.5">
              {roomState.roundHistory.map((rh, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-white/5 px-2.5 py-2 border border-white/5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">
                      Round {rh.roundNumber}
                      {typeof rh.wordCount === "number" && (
                        <span className="ml-1.5 font-normal text-neutral-400">
                          ({rh.wordCount} {rh.wordCount === 1 ? "word" : "words"})
                        </span>
                      )}
                    </span>
                    <span className="font-bold text-amber-400">
                      {rh.winnerId === currentPlayer.id ? "You won" : `${rh.winnerName} won`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-neutral-400">{rh.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2">
          <button
            onClick={onRematch}
            type="button"
            className="w-full rounded-2xl bg-[#0ea5e9] py-3.5 text-base font-black text-white shadow-lg transition active:scale-95 hover:bg-[#0284c7]"
          >
            Play Rematch 🔄
          </button>
          <button
            onClick={onLeaveRoom}
            type="button"
            className="w-full rounded-xl py-2 text-xs font-semibold text-neutral-400 hover:text-white"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { playVictory, playDefeat, playTie } from "../lib/sound";
import { ConfettiBurst } from "./ConfettiBurst";
import { UserAvatar } from "./UserAvatar";
import type { Player, RoomState } from "../types/game";

interface GameOverModalProps {
  roomState: RoomState;
  currentPlayer: Player | null;
  onRematch: () => void;
  onLeaveRoom: () => void;
}

export function GameOverModal({
  roomState,
  currentPlayer,
  onRematch,
  onLeaveRoom,
}: GameOverModalProps) {
  const isSpectator = !currentPlayer;
  const currentPlayerId = currentPlayer?.id ?? null;
  const isMultiPlayer = roomState.players.length > 2;
  const leftPlayer = currentPlayer
    ? currentPlayer
    : roomState.players[0]!;
  const rightPlayer = currentPlayer
    ? roomState.players.find((p) => p.id !== currentPlayer.id)
    : roomState.players[1];
  const opponent = currentPlayer ? rightPlayer : roomState.players[0];
  const rankedPlayers = [...roomState.players].sort((a, b) => {
    if (Boolean(a.forfeited) !== Boolean(b.forfeited)) {
      return a.forfeited ? 1 : -1;
    }
    return (b.score || 0) - (a.score || 0);
  });

  const activePlayers = rankedPlayers.filter((p) => !p.forfeited);
  const topScore = activePlayers[0]?.score ?? 0;
  const topScorers = activePlayers.filter((p) => (p.score || 0) === topScore);

  let winnerPlayer: Player | null = null;
  if (roomState.endReason === "draw_agreed") {
    winnerPlayer = null;
  } else if (roomState.winnerId) {
    winnerPlayer = roomState.players.find((p) => p.id === roomState.winnerId) || null;
  } else if (topScorers.length === 1 && topScorers[0]) {
    winnerPlayer = topScorers[0];
  }

  const myScore = leftPlayer.score || 0;
  const oppScore = rightPlayer?.score || 0;
  const isAgreedDraw = roomState.endReason === "draw_agreed";
  const isCheatForfeit = roomState.endReason === "cheat_forfeit";
  const isForfeit = roomState.endReason === "forfeit" || isCheatForfeit;
  const isWinner = Boolean(currentPlayerId) && !isAgreedDraw && winnerPlayer?.id === currentPlayerId;
  const isTie = isAgreedDraw || winnerPlayer === null;
  const scoreDiff = Math.abs(myScore - oppScore);
  const minutes = Math.round((roomState.matchDurationSeconds || 300) / 60);

  const wordCountsByPlayer = roomState.wordChain.reduce<Record<string, number>>((acc, w) => {
    acc[w.playerId] = (acc[w.playerId] || 0) + 1;
    return acc;
  }, {});

  // Play victory, defeat, or tie sound when modal appears
  useEffect(() => {
    if (isSpectator || isTie) {
      playTie();
    } else if (isWinner) {
      playVictory();
    } else {
      playDefeat();
    }
  }, [isSpectator, isWinner, isTie]);

  const myWordsCount = roomState.wordChain.filter(
    (w) => w.playerId === leftPlayer.id
  ).length;
  const oppWordsCount = roomState.wordChain.filter(
    (w) => w.playerId === rightPlayer?.id
  ).length;

  // Match Highlights
  const longestWord = roomState.wordChain.reduce(
    (best, cur) => (!best || cur.word.length > best.word.length ? cur : best),
    null as (typeof roomState.wordChain)[number] | null
  );
  const highestScoringWord = roomState.wordChain.reduce(
    (best, cur) => (!best || cur.score > best.score ? cur : best),
    null as (typeof roomState.wordChain)[number] | null
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      {isWinner && <ConfettiBurst />}

      <div className="relative z-10 w-full max-w-sm rounded-3xl border border-white/15 bg-neutral-900 p-5 text-center text-white shadow-2xl max-h-[92dvh] overflow-y-auto">
        <div className="text-5xl">
          {isTie ? "🤝" : isSpectator ? "🏁" : isWinner ? "🏆" : isCheatForfeit ? "🚫" : "😔"}
        </div>
        <h2 className="mt-2.5 text-2xl font-black">
          {isAgreedDraw
            ? "Draw Agreed!"
            : isTie
            ? "It's a Tie!"
            : isSpectator
            ? `${winnerPlayer?.name || "Player"} Won!`
            : isCheatForfeit && isWinner
            ? "You Won! (Fair Play)"
            : isCheatForfeit
            ? "Disqualified!"
            : isForfeit && isWinner
            ? "You Won by Forfeit!"
            : isWinner
            ? "You Won!"
            : `${winnerPlayer?.name || "Opponent"} Won!`}
        </h2>
        <p className="mt-1 text-xs font-semibold text-amber-400">
          {isAgreedDraw
            ? isMultiPlayer
              ? `All players agreed to a draw!`
              : `Match ended in a mutual draw (${myScore}–${oppScore} pts)`
            : isSpectator && winnerPlayer
            ? `${winnerPlayer.name} finished ahead with ${winnerPlayer.score} pts!`
            : isCheatForfeit && isWinner
            ? `${opponent?.name || "Opponent"} disqualified (2/2 app switches)`
            : isCheatForfeit
            ? "You left the game screen twice (2/2 strikes)"
            : isForfeit && isWinner
            ? isMultiPlayer
              ? `Last active player standing — won by forfeit!`
              : `${opponent?.name || "Opponent"} exited the match early`
            : isForfeit
            ? "Match ended by forfeit"
            : isTie
            ? `${minutes}-minute match tied at ${topScore} points`
            : isMultiPlayer
            ? `${winnerPlayer?.name} topped the ${roomState.players.length}-player leaderboard with ${winnerPlayer?.score || 0} pts!`
            : isWinner
            ? `Won the ${minutes}-min match by ${scoreDiff} ${scoreDiff === 1 ? "pt" : "pts"}!`
            : `Lost the ${minutes}-min match by ${scoreDiff} ${scoreDiff === 1 ? "pt" : "pts"}`}
        </p>

        {/* Primary Scoreboard: 2-Column Duo or Ranked Multi-Player Leaderboard */}
        {isMultiPlayer ? (
          <div className="my-4 space-y-2 text-left">
            {rankedPlayers.map((p, idx) => {
              const pIsMe = Boolean(currentPlayerId) && p.id === currentPlayerId;
              const pIsWinner = !isAgreedDraw && winnerPlayer?.id === p.id;
              const pWords = wordCountsByPlayer[p.id] || 0;
              const rankBadge = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 ${
                    pIsWinner
                      ? "border-amber-400/70 bg-amber-400/10"
                      : pIsMe
                      ? "border-sky-400/40 bg-sky-500/10"
                      : "border-white/10 bg-black/40"
                  } ${p.forfeited ? "opacity-55" : ""}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 text-center text-sm font-black shrink-0">{rankBadge}</span>
                    <UserAvatar
                      name={p.name}
                      avatarColor={p.avatarColor}
                      avatarEmoji={p.isBot ? "🤖" : p.avatarEmoji}
                      avatarImage={p.avatarUrl}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-white">
                        {p.name}
                        {pIsMe ? " (You)" : ""}
                      </p>
                      <p className="text-[10px] text-neutral-400">
                        {pWords} {pWords === 1 ? "word" : "words"}
                        {p.forfeited
                          ? (p.tabStrikes || 0) >= 2
                            ? " • Disqualified"
                            : " • Exited"
                          : ""}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="font-mono text-lg font-black text-white">{p.score}</span>
                    <span className="ml-1 text-[10px] text-neutral-400">pts</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="my-4 grid grid-cols-2 gap-2.5">
            {/* Left / Current Player Card */}
            <div
              className={`rounded-2xl p-3 border ${
                winnerPlayer?.id === leftPlayer.id
                  ? "border-amber-400/70 bg-sky-500/15"
                  : "border-white/10 bg-black/40"
              }`}
            >
              <div className="flex items-center justify-center gap-1.5 min-w-0">
                <UserAvatar
                  name={leftPlayer.name}
                  avatarColor={leftPlayer.avatarColor || "sky"}
                  avatarEmoji={leftPlayer.isBot ? "🤖" : leftPlayer.avatarEmoji}
                  avatarImage={leftPlayer.avatarUrl}
                  size="xs"
                  className="!h-6 !w-6 !text-[10px]"
                />
                <span className="truncate text-xs font-bold text-sky-400">
                  {leftPlayer.name}
                  {currentPlayerId === leftPlayer.id ? " (You)" : ""}
                </span>
              </div>
              {winnerPlayer?.id === leftPlayer.id && (
                <span className="mt-1 inline-block rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-black tracking-wider text-amber-300 uppercase">
                  Winner
                </span>
              )}
              <div className="mt-2">
                <p className="font-mono text-3xl font-black text-white">{myScore}</p>
                <p className="text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                  Points
                </p>
              </div>
              <div className="mt-2 border-t border-white/10 pt-1.5">
                <p className="text-[11px] font-semibold text-neutral-400">
                  {myWordsCount} {myWordsCount === 1 ? "word" : "words"}
                </p>
              </div>
            </div>

            {/* Right / Opponent Card */}
            <div
              className={`rounded-2xl p-3 border ${
                winnerPlayer?.id === rightPlayer?.id
                  ? "border-amber-400/70 bg-emerald-500/15"
                  : "border-white/10 bg-black/40"
              }`}
            >
              <div className="flex items-center justify-center gap-1.5 min-w-0">
                {rightPlayer && (
                  <UserAvatar
                    name={rightPlayer.name}
                    avatarColor={rightPlayer.avatarColor}
                    avatarEmoji={rightPlayer.isBot ? "🤖" : rightPlayer.avatarEmoji}
                    avatarImage={rightPlayer.avatarUrl}
                    size="xs"
                    className="!h-6 !w-6 !text-[10px]"
                  />
                )}
                <span className="truncate text-xs font-bold text-emerald-400">
                  {rightPlayer?.name || "Opponent"}
                </span>
              </div>
              {winnerPlayer?.id === rightPlayer?.id && (
                <span className="mt-1 inline-block rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-black tracking-wider text-amber-300 uppercase">
                  Winner
                </span>
              )}
              <div className="mt-2">
                <p className="font-mono text-3xl font-black text-white">{oppScore}</p>
                <p className="text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                  Points
                </p>
              </div>
              <div className="mt-2 border-t border-white/10 pt-1.5">
                <p className="text-[11px] font-semibold text-neutral-400">
                  {oppWordsCount} {oppWordsCount === 1 ? "word" : "words"}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Match Highlights */}
        <div className="mb-4 space-y-2 rounded-2xl border border-white/10 bg-black/40 p-3 text-left text-xs">
          <div className="flex items-center justify-between text-neutral-300 pb-1.5 border-b border-white/10">
            <span>
              Match: <strong>{minutes} min</strong>
            </span>
            <span>
              Total Words: <strong>{roomState.wordChain.length}</strong>
            </span>
          </div>

          {longestWord && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-400">📏 Longest Word</span>
              <span className="truncate font-bold text-sky-300">
                {longestWord.word.toUpperCase()} ({longestWord.word.length}) •{" "}
                {longestWord.playerId === currentPlayerId ? "You" : longestWord.playerName}
              </span>
            </div>
          )}

          {highestScoringWord && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-400">🔥 Top Scorer</span>
              <span className="truncate font-bold text-amber-300">
                {highestScoringWord.word.toUpperCase()} (+{highestScoringWord.score} pts) •{" "}
                {highestScoringWord.playerId === currentPlayerId
                  ? "You"
                  : highestScoringWord.playerName}
              </span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          {isSpectator ? (
            <>
              <button
                onClick={onLeaveRoom}
                type="button"
                className="w-full rounded-2xl bg-[#2EE59D] py-3.5 text-base font-black text-[#04140D] shadow-lg transition active:scale-95 hover:bg-[#5CF5B8]"
              >
                Back to Lobby
              </button>
              <p className="text-[11px] font-medium text-neutral-400">
                Stay here if players rematch — next match will stream live automatically.
              </p>
            </>
          ) : (
            <>
              <button
                onClick={onRematch}
                type="button"
                className="w-full rounded-2xl bg-[#0ea5e9] py-3.5 text-base font-black text-white shadow-lg transition active:scale-95 hover:bg-[#0284c7]"
              >
                Play Rematch ({minutes} Min) 🔄
              </button>
              <button
                onClick={onLeaveRoom}
                type="button"
                className="w-full rounded-xl py-2 text-xs font-semibold text-neutral-400 hover:text-white"
              >
                Back to Lobby
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

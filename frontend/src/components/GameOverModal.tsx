"use client";

import { useEffect, useState } from "react";
import { playVictory, playDefeat, playTie } from "../lib/sound";
import { ConfettiBurst } from "./ConfettiBurst";
import { MatchAnalysisChart, type AnalysisPlayer } from "./MatchAnalysisChart";
import { UserAvatar } from "./UserAvatar";
import type { Player, RoomState } from "../types/game";

interface GameOverModalProps {
  roomState: RoomState;
  currentPlayer: Player | null;
  onRematch: () => void;
  onLeaveRoom: () => void;
  onOpenFeedback?: () => void;
}

export function GameOverModal({
  roomState,
  currentPlayer,
  onRematch,
  onLeaveRoom,
  onOpenFeedback,
}: GameOverModalProps) {
  const [tab, setTab] = useState<"overview" | "stats" | "words">("overview");
  const [copiedShare, setCopiedShare] = useState(false);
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

  const handleShareMatch = async () => {
    const shareUrl = window.location.origin;
    const scoreLine = isMultiPlayer
      ? rankedPlayers.map((p, idx) => `#${idx + 1} ${p.name} (${p.score})`).join(" • ")
      : `${leftPlayer.name} ${myScore} – ${oppScore} ${rightPlayer?.name || "Opponent"}`;

    const headline = isSpectator
      ? `👀 Watched a crazy Word Antakshari match!`
      : isWinner
      ? `🏆 Won my Word Antakshari match!`
      : isTie
      ? `🤝 Tied a thriller on Word Antakshari!`
      : `⚡ Just played a fast ${minutes}m Word Antakshari duel!`;

    const text =
      `${headline}\n` +
      `📊 ${scoreLine}\n` +
      `🔗 Chain: ${roomState.wordChain.length} words` +
      (highestScoringWord
        ? ` • Best word: ${highestScoringWord.word.toUpperCase()} (+${highestScoringWord.score})`
        : "") +
      `\n\nThink you can beat me? Play now 👉 ${shareUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: "Word Antakshari Result", text, url: shareUrl });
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

  const MULTI_CHART_COLORS = ["#38BDF8", "#2EE59D", "#A78BFA", "#FBBF24"];
  const analysisPlayers: AnalysisPlayer[] = isMultiPlayer
    ? roomState.players.map((p, idx) => ({
        id: p.id,
        name: p.id === currentPlayerId ? `${p.name} (You)` : p.name,
        score: p.score || 0,
        colorHex:
          p.id === currentPlayerId
            ? "#38BDF8"
            : MULTI_CHART_COLORS[(idx + 1) % MULTI_CHART_COLORS.length]!,
      }))
    : [
        {
          id: leftPlayer.id,
          name: leftPlayer.id === currentPlayerId ? "You" : leftPlayer.name,
          score: myScore,
          colorHex: "#38BDF8",
        },
        ...(rightPlayer
          ? [
              {
                id: rightPlayer.id,
                name: rightPlayer.name,
                score: oppScore,
                colorHex: "#2EE59D",
              },
            ]
          : []),
      ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      {isWinner && <ConfettiBurst />}

      <div className="relative z-10 w-full max-w-sm overflow-hidden rounded-3xl border border-white/15 bg-[#0D1513]/95 p-5 text-center text-white shadow-2xl backdrop-blur-2xl max-h-[92dvh] overflow-y-auto animate-pop-in">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 left-1/2 h-36 w-64 -translate-x-1/2 rounded-full bg-[#2EE59D]/15 blur-2xl"
        />
        <div className="relative text-5xl">
          {isTie ? "🤝" : isSpectator ? "🏁" : isWinner ? "🏆" : isCheatForfeit ? "🚫" : "😔"}
        </div>
        <h2 className="relative mt-2.5 text-2xl font-black tracking-tight">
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
        <p className="relative mt-1 text-xs font-semibold text-amber-300">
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

        {/* Overview / Statistics / Words Tab Switcher */}
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-black/45 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab("overview")}
            className={`rounded-xl py-1.5 transition ${
              tab === "overview"
                ? "bg-white/[0.12] text-[#7BFFC8]"
                : "text-white/50 hover:text-white"
            }`}
          >
            Overview 📈
          </button>
          <button
            type="button"
            onClick={() => setTab("stats")}
            className={`rounded-xl py-1.5 transition ${
              tab === "stats"
                ? "bg-white/[0.12] text-[#7BFFC8]"
                : "text-white/50 hover:text-white"
            }`}
          >
            Stats 📊
          </button>
          <button
            type="button"
            onClick={() => setTab("words")}
            className={`rounded-xl py-1.5 transition ${
              tab === "words"
                ? "bg-white/[0.12] text-[#7BFFC8]"
                : "text-white/50 hover:text-white"
            }`}
          >
            Words ({roomState.wordChain.length})
          </button>
        </div>

        {tab === "words" ? (
          <div className="my-3.5 max-h-[260px] space-y-1.5 overflow-y-auto rounded-2xl border border-white/10 bg-black/40 p-2.5 text-left text-xs">
            {roomState.wordChain.length === 0 ? (
              <p className="py-6 text-center text-white/50">No words were played in this match.</p>
            ) : (
              roomState.wordChain.map((entry, idx) => {
                const isMine = Boolean(currentPlayerId && entry.playerId === currentPlayerId);
                return (
                  <div
                    key={`${entry.word}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#111A18] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[10px] text-white/40 mr-1.5">
                        #{idx + 1}
                      </span>
                      <span className="font-bold text-white">{entry.word}</span>
                      <span
                        className={`ml-1.5 text-[10px] font-semibold ${
                          isMine ? "text-sky-300" : "text-emerald-300"
                        }`}
                      >
                        • {isMine ? "You" : entry.playerName}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-black text-[#7BFFC8]">
                      +{entry.score}
                      {(entry.speedBonus || 0) > 0 ? " ⚡" : ""}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        ) : tab === "stats" ? (
          <div className="my-3.5">
            <MatchAnalysisChart
              players={analysisPlayers}
              words={roomState.wordChain}
              durationSeconds={roomState.matchDurationSeconds}
              endReason={roomState.endReason}
              matchEndsAt={roomState.matchEndsAt}
              mode="breakdown"
            />
          </div>
        ) : (
          <>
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
                      ? "border-amber-400/65 bg-amber-400/10 shadow-[0_0_18px_rgba(251,191,36,0.12)]"
                      : pIsMe
                      ? "border-sky-400/45 bg-sky-500/10"
                      : "border-white/10 bg-black/35"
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
                      <p className="text-[10px] text-white/50">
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
                    <span className="ml-1 text-[10px] text-white/50">pts</span>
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
                  ? "border-amber-400/65 bg-sky-500/15 shadow-[0_0_18px_rgba(251,191,36,0.1)]"
                  : "border-white/10 bg-black/35"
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
                <span className="truncate text-xs font-bold text-sky-300">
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
                <p className="text-[10px] font-bold tracking-wider text-white/45 uppercase">
                  Points
                </p>
              </div>
              <div className="mt-2 border-t border-white/10 pt-1.5">
                <p className="text-[11px] font-semibold text-white/55">
                  {myWordsCount} {myWordsCount === 1 ? "word" : "words"}
                </p>
              </div>
            </div>

            {/* Right / Opponent Card */}
            <div
              className={`rounded-2xl p-3 border ${
                winnerPlayer?.id === rightPlayer?.id
                  ? "border-amber-400/65 bg-emerald-500/15 shadow-[0_0_18px_rgba(251,191,36,0.1)]"
                  : "border-white/10 bg-black/35"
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
                <span className="truncate text-xs font-bold text-[#7BFFC8]">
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
                <p className="text-[10px] font-bold tracking-wider text-white/45 uppercase">
                  Points
                </p>
              </div>
              <div className="mt-2 border-t border-white/10 pt-1.5">
                <p className="text-[11px] font-semibold text-white/55">
                  {oppWordsCount} {oppWordsCount === 1 ? "word" : "words"}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Interactive Stepped Score Graph */}
        {roomState.wordChain.length > 0 && (
          <div className="mb-3">
            <MatchAnalysisChart
              players={analysisPlayers}
              words={roomState.wordChain}
              durationSeconds={roomState.matchDurationSeconds}
              endReason={roomState.endReason}
              matchEndsAt={roomState.matchEndsAt}
              mode="graph"
            />
          </div>
        )}

        {/* Match Highlights */}
        <div className="mb-4 space-y-2 rounded-2xl border border-white/10 bg-black/40 p-3 text-left text-xs">
          <div className="flex items-center justify-between text-white/75 pb-1.5 border-b border-white/10">
            <span>
              Match: <strong className="text-white">{minutes} min</strong>
            </span>
            <span>
              Total Words: <strong className="font-mono text-[#7BFFC8]">{roomState.wordChain.length}</strong>
            </span>
          </div>

          {longestWord && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/50">📏 Longest Word</span>
              <span className="truncate font-bold text-sky-300">
                {longestWord.word.toUpperCase()} ({longestWord.word.length}) •{" "}
                {longestWord.playerId === currentPlayerId ? "You" : longestWord.playerName}
              </span>
            </div>
          )}

          {highestScoringWord && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/50">🔥 Top Scorer</span>
              <span className="truncate font-bold text-amber-300">
                {highestScoringWord.word.toUpperCase()} (+{highestScoringWord.score} pts) •{" "}
                {highestScoringWord.playerId === currentPlayerId
                  ? "You"
                  : highestScoringWord.playerName}
              </span>
            </div>
          )}
        </div>
          </>
        )}

        {/* Action Buttons */}
        <div className="space-y-2">
          {isSpectator ? (
            <>
              <button
                onClick={onLeaveRoom}
                type="button"
                className="w-full rounded-2xl bg-gradient-to-b from-[#5CF5B8] to-[#22CF8B] py-3.5 text-base font-black text-[#04140D] shadow-[0_4px_0_#128457] transition active:translate-y-[1px] active:scale-[0.99] hover:brightness-105"
              >
                Back to Lobby
              </button>
              <button
                onClick={() => void handleShareMatch()}
                type="button"
                className="w-full rounded-xl border border-white/15 bg-white/[0.05] py-2.5 text-xs font-bold text-white/85 transition hover:bg-white/[0.1]"
              >
                {copiedShare ? "Copied Match Card ✓" : "🚀 Share Match Highlights"}
              </button>
              <p className="text-[11px] font-medium text-white/50">
                Stay here if players rematch — next match will stream live automatically.
              </p>
            </>
          ) : (
            <>
              <button
                onClick={onRematch}
                type="button"
                className="w-full rounded-2xl bg-gradient-to-b from-[#5CF5B8] to-[#22CF8B] py-3.5 text-base font-black text-[#04140D] shadow-[0_4px_0_#128457] transition active:translate-y-[1px] active:scale-[0.99] hover:brightness-105"
              >
                Play Rematch ({minutes} Min) 🔄
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => void handleShareMatch()}
                  type="button"
                  className="rounded-xl border border-[#2EE59D]/35 bg-[#2EE59D]/10 py-2.5 text-xs font-bold text-[#7BFFC8] transition hover:bg-[#2EE59D]/20"
                >
                  {copiedShare ? "Copied ✓" : "🚀 Challenge / Share"}
                </button>
                <button
                  onClick={onLeaveRoom}
                  type="button"
                  className="rounded-xl border border-white/10 bg-white/[0.04] py-2.5 text-xs font-bold text-white/70 transition hover:bg-white/[0.08] hover:text-white"
                >
                  Back to Lobby
                </button>
              </div>
            </>
          )}

          {onOpenFeedback && (
            <button
              type="button"
              onClick={onOpenFeedback}
              className="mx-auto mt-1 block text-[11px] font-semibold text-white/45 transition hover:text-[#7BFFC8]"
            >
              💬 Spot a bug or missing word? Give Feedback
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

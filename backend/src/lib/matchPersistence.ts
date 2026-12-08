import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./services.js";
import type { RoomState } from "./types.js";

export async function persistMatchResult(room: RoomState): Promise<string | null> {
  try {
    if (room.players.length < 2) return null;

    const ranked = [...room.players].sort((a, b) => {
      if (Boolean(a.forfeited) !== Boolean(b.forfeited)) {
        return a.forfeited ? 1 : -1;
      }
      return b.score - a.score;
    });
    const p1 = ranked[0];
    const p2 = ranked[1];
    if (!p1 || !p2) return null;

    const isDraw = room.endReason === "draw_agreed" || (!room.winnerId && winnerIsTie(room));
    let winnerName = "Tie";
    if (!isDraw && room.winnerId) {
      winnerName = room.players.find((p) => p.id === room.winnerId)?.name || "Tie";
    } else if (!isDraw && p1.score > p2.score && !p1.forfeited) {
      winnerName = p1.name;
    }

    const standingsSummary =
      room.players.length > 2
        ? ` | Standings: ${ranked.map((p) => `${p.name}: ${p.score}`).join(", ")}`
        : "";

    const wordsByPlayer = new Map<string, { count: number; longest: string | null }>();
    for (const entry of room.wordChain) {
      const prev = wordsByPlayer.get(entry.playerId) || { count: 0, longest: null };
      prev.count += 1;
      if (!prev.longest || entry.word.length > prev.longest.length) {
        prev.longest = entry.word;
      }
      wordsByPlayer.set(entry.playerId, prev);
    }

    const createdId = await prisma.$transaction(async (tx) => {
      const created = await tx.match.create({
        data: {
          roomCode: room.roomCode,
          player1Name: p1.name,
          player2Name: p2.name,
          player1Score: p1.score,
          player2Score: p2.score,
          winnerName,
          roundsPlayed: Math.max(1, room.roundHistory.length),
          totalWords: room.wordChain.length,
          durationSeconds: room.matchDurationSeconds || 300,
          endReason: room.endReason ?? null,
          wordsJson: room.wordChain as unknown as Prisma.InputJsonValue,
          rounds: {
            create: room.roundHistory.map((rh) => ({
              roundNumber: rh.roundNumber,
              winnerName: rh.winnerName,
              reason: `${rh.reason}${standingsSummary}`,
            })),
          },
          participants: {
            create: room.players.map((p, idx) => ({
              userId: p.userId || null,
              playerName: p.name,
              seatOrder: idx,
              score: p.score,
              wordsCount: wordsByPlayer.get(p.id)?.count || 0,
              isWinner: !isDraw && Boolean(room.winnerId && room.winnerId === p.id),
              forfeited: Boolean(p.forfeited),
              tabStrikes: p.tabStrikes || 0,
            })),
          },
        },
      });

      // Update career statistics for authenticated human players in PvP-only matches (no Bots)
      const roomHasBot = Boolean(room.isSoloBot || room.players.some((p) => p.isBot));
      if (!roomHasBot) {
        for (const p of room.players) {
          if (!p.userId || p.isBot) continue;
          const user = await tx.user.findUnique({ where: { id: p.userId } });
          if (!user) continue;

          const playerWon = !isDraw && Boolean(room.winnerId && room.winnerId === p.id);
          const playerDrew = isDraw && !p.forfeited;
          const playerLost = !playerWon && !playerDrew;

          const nextStreak = playerWon ? user.currentStreak + 1 : playerDrew ? user.currentStreak : 0;
          const nextBestStreak = Math.max(user.bestStreak, nextStreak);
          const matchLongest = wordsByPlayer.get(p.id)?.longest || null;
          const nextLongest =
            matchLongest && (!user.longestWord || matchLongest.length > user.longestWord.length)
              ? matchLongest
              : user.longestWord;

          await tx.user.update({
            where: { id: user.id },
            data: {
              matchesPlayed: { increment: 1 },
              wins: { increment: playerWon ? 1 : 0 },
              losses: { increment: playerLost ? 1 : 0 },
              draws: { increment: playerDrew ? 1 : 0 },
              totalScore: { increment: p.score },
              bestMatchScore: Math.max(user.bestMatchScore, p.score),
              longestWord: nextLongest,
              currentStreak: nextStreak,
              bestStreak: nextBestStreak,
              lastSeenAt: new Date(),
            },
          });
        }
      }

      return created.id;
    });

    return createdId;
  } catch (error) {
    console.error("Failed to persist match result:", error);
    return null;
  }
}

function winnerIsTie(room: RoomState): boolean {
  const active = room.players.filter((p) => !p.forfeited);
  const pool = active.length > 0 ? active : room.players;
  if (pool.length < 2) return false;
  const maxScore = Math.max(...pool.map((p) => p.score));
  return pool.filter((p) => p.score === maxScore).length > 1;
}

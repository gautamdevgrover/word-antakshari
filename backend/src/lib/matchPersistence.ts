import { prisma } from "./services.js";
import type { RoomState } from "./types.js";

export async function persistMatchResult(room: RoomState): Promise<string | null> {
  try {
    if (room.players.length < 2) return null;

    const ranked = [...room.players].sort((a, b) => b.score - a.score);
    const p1 = ranked[0];
    const p2 = ranked[1];
    if (!p1 || !p2) return null;

    let winnerName = "Tie";
    if (room.endReason === "draw_agreed") {
      winnerName = "Tie";
    } else if (room.winnerId) {
      winnerName = room.players.find((p) => p.id === room.winnerId)?.name || "Tie";
    } else if (p1.score > p2.score) {
      winnerName = p1.name;
    }

    const standingsSummary =
      room.players.length > 2
        ? ` | Standings: ${ranked.map((p) => `${p.name}: ${p.score}`).join(", ")}`
        : "";

    const created = await prisma.match.create({
      data: {
        roomCode: room.roomCode,
        player1Name: p1.name,
        player2Name: p2.name,
        player1Score: p1.score,
        player2Score: p2.score,
        winnerName,
        roundsPlayed: Math.max(1, room.roundHistory.length),
        totalWords: room.wordChain.length,
        rounds: {
          create: room.roundHistory.map((rh) => ({
            roundNumber: rh.roundNumber,
            winnerName: rh.winnerName,
            reason: `${rh.reason}${standingsSummary}`,
          })),
        },
      },
    });

    return created.id;
  } catch (error) {
    console.error("Failed to persist match result:", error);
    return null;
  }
}

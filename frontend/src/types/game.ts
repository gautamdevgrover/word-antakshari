export type RoomStatus = 'waiting' | 'starting' | 'active' | 'round_over' | 'game_over';

export type MatchDurationSeconds = 180 | 300 | 600;
export type MaxPlayersOption = 2 | 3 | 4;

export interface Player {
  id: string;
  name: string;
  socketId: string;
  score: number;
  roundsWon: number;
  connected: boolean;
  forfeited?: boolean;
  tabStrikes?: number;
  lastStrikeAt?: number;
}

export interface WordEntry {
  word: string;
  playerId: string;
  playerName: string;
  score: number;
  speedBonus?: number;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  timestamp: number;
}

export interface RoundResult {
  roundNumber: number;
  winnerId: string;
  winnerName: string;
  reason: string;
  wordCount?: number;
}

export type MatchEndReason = "timeout" | "draw_agreed" | "forfeit" | "cheat_forfeit";

export interface LastEvent {
  type: "turn_timeout" | "match_end" | "draw_declined" | "player_left" | "tab_warning";
  message: string;
  timestamp: number;
}

export interface RoomState {
  roomCode: string;
  hostId: string;
  status: RoomStatus;
  maxPlayers: MaxPlayersOption;
  players: Player[];
  currentRound: number;
  totalRounds: number;
  targetWins: number;
  currentTurnPlayerId: string | null;
  requiredLetter: string | null;
  lastWord: string | null;
  turnStartedAt?: number | null;
  turnExpiresAt: number | null;
  matchDurationSeconds: number;
  matchEndsAt: number | null;
  readyPlayerIds?: string[];
  turnDurationSeconds: number;
  roundHistory: RoundResult[];
  wordChain: WordEntry[];
  lastEvent?: LastEvent | null;
  drawOfferBy?: string | null;
  drawAcceptedBy?: string[];
  endReason?: MatchEndReason | null;
  winnerId?: string | null;
}

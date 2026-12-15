export type RoomStatus = 'waiting' | 'starting' | 'active' | 'round_over' | 'game_over';

export type MatchDurationSeconds = 180 | 300 | 600;
export type MaxPlayersOption = 2 | 3 | 4;
export type BotDifficulty = "easy" | "medium" | "hard" | "insane";

export interface Player {
  id: string;
  name: string;
  userId?: string | null;
  username?: string | null;
  avatarColor?: string;
  avatarEmoji?: string | null;
  avatarUrl?: string | null;
  socketId: string;
  score: number;
  roundsWon: number;
  connected: boolean;
  isBot?: boolean;
  forfeited?: boolean;
  tabStrikes?: number;
  lastStrikeAt?: number;
}

export interface PublicUserProfile {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarEmoji: string | null;
  avatarImage: string | null;
  wins: number;
  losses: number;
  draws: number;
  matchesPlayed: number;
  totalScore: number;
  bestMatchScore: number;
  longestWord: string | null;
  currentStreak: number;
  bestStreak: number;
  dailyStreak?: number;
  lastDailyDate?: string | null;
  isAdmin?: boolean;
  lastSeenAt?: string;
  createdAt?: string;
}

export interface WordEntry {
  word: string;
  playerId: string;
  playerName: string;
  score: number;
  speedBonus?: number;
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
  isSoloBot?: boolean;
  botDifficulty?: BotDifficulty;
  players: Player[];
  currentRound: number;
  totalRounds: number;
  targetWins: number;
  currentTurnPlayerId: string | null;
  requiredLetter: string | null;
  lastWord: string | null;
  turnStartedAt?: number | null;
  turnExpiresAt: number | null; // epoch ms for 11s turn
  matchDurationSeconds: number; // 180 (3m), 300 (5m), or 600 (10m)
  matchEndsAt: number | null; // epoch ms when match finishes
  readyPlayerIds?: string[];
  turnDurationSeconds: number; // default 11
  roundHistory: RoundResult[];
  wordChain: WordEntry[];
  lastEvent?: LastEvent | null;
  drawOfferBy?: string | null;
  drawAcceptedBy?: string[];
  endReason?: MatchEndReason | null;
  winnerId?: string | null;
  spectatorCount?: number;
  spectators?: SpectatorSummary[];
}

export interface SpectatorSummary {
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarEmoji?: string | null;
  avatarUrl?: string | null;
}

export interface LiveMatchSummary {
  roomCode: string;
  isSoloBot: boolean;
  botDifficulty?: BotDifficulty;
  maxPlayers: MaxPlayersOption;
  matchDurationSeconds: number;
  matchEndsAt: number | null;
  wordCount: number;
  spectatorCount: number;
  players: Array<{
    id: string;
    name: string;
    username?: string | null;
    avatarColor?: string;
    avatarEmoji?: string | null;
    avatarUrl?: string | null;
    score: number;
    isBot?: boolean;
    forfeited?: boolean;
    connected: boolean;
  }>;
}

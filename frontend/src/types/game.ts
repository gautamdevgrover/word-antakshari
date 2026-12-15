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
  avatarEmoji?: string | null;
  avatarImage?: string | null;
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

export interface FriendSummary {
  friendshipId: string;
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  wins: number;
  matchesPlayed: number;
  bestStreak: number;
  online: boolean;
  roomCode: string | null;
  roomStatus?: RoomStatus | null;
  lastSeenAt?: string | null;
}

export interface FriendRequestItem {
  friendshipId: string;
  createdAt: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarColor: string;
    avatarEmoji?: string | null;
    avatarImage?: string | null;
    wins: number;
    matchesPlayed: number;
  };
}

export interface SearchUserResult {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  wins: number;
  matchesPlayed: number;
  relation: "none" | "friends" | "outgoing" | "incoming";
  friendshipId: string | null;
}

export interface MatchHistoryItem {
  id: string;
  roomCode: string;
  winnerName: string;
  durationSeconds: number;
  endReason: string | null;
  totalWords: number;
  createdAt: string;
  participants: Array<{
    userId: string | null;
    playerName: string;
    seatOrder: number;
    score: number;
    wordsCount: number;
    isWinner: boolean;
    forfeited: boolean;
    tabStrikes: number;
  }>;
  words: WordEntry[];
}

export interface RoomInvitePayload {
  inviteId: string;
  roomCode: string;
  maxPlayers: MaxPlayersOption;
  matchDurationSeconds: number;
  fromUser: {
    id: string;
    username: string;
    displayName: string;
    avatarColor: string;
  };
  timestamp: number;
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

export interface SpectatorCheerEvent {
  id: string;
  emoji: string;
  spectatorName: string;
  spectatorUsername: string;
  avatarColor: string;
  timestamp: number;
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

export interface DailyLeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  score: number;
  wordsCount: number;
  longestWord: string | null;
  createdAt: string;
}

export interface DailyWordItem {
  word: string;
  score: number;
  speedBonus: number;
  timestamp: number;
}

export interface DailyChallengeSummary {
  dateKey: string;
  seedWord: string;
  durationSeconds: number;
  nextResetAt: string;
  totalParticipants: number;
  leaderboard: DailyLeaderboardEntry[];
  dailyStreak: number;
  myEntry: {
    score: number;
    wordsCount: number;
    longestWord: string | null;
    rank: number | null;
    words: DailyWordItem[];
    createdAt: string;
  } | null;
}

export interface PublicStatsSummary {
  onlinePlayers: number;
  liveMatches: number;
  totalMatchesPlayed: number;
  totalPlayers: number;
}

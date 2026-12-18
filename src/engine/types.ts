export type RoomPhase = 'lobby' | 'playing' | 'reviewing' | 'results' | 'finished';

export type RoundEndReason = 'autobus_complete' | 'timeout';

export type AvatarId =
  | 'bus_captain'
  | 'desert_fox'
  | 'falcon'
  | 'jasmine'
  | 'nile_cat'
  | 'lantern'
  | 'compass'
  | 'camel';

export interface Category {
  id: string;
  label: string;
  isDefault: boolean;
}

export interface Player {
  id: string;
  name: string;
  avatarId: AvatarId;
  isHost: boolean;
  isOnline: boolean;
  isReady: boolean;
  totalScore: number;
  joinedAt: number;
  lastSeenAt: number;
}

export interface ScoringRules {
  uniqueValidPoints: number;
  duplicateValidPoints: number;
  rejectedOrEmptyPoints: number;
  tieAcceptsAnswer: boolean;
}

export interface AnswerEntry {
  playerId: string;
  categoryId: string;
  rawText: string;
  normalizedText: string;
  isEmpty: boolean;
  startsWithLetter: boolean;
  updatedAt: number;
}

export interface AnswerVoteMap {
  /** voterId -> true (approved) | false (rejected) */
  [voterId: string]: boolean;
}

export interface EvaluatedAnswer {
  answerKey: string;
  playerId: string;
  categoryId: string;
  rawText: string;
  normalizedText: string;
  isEmpty: boolean;
  startsWithLetter: boolean;
  yesCount: number;
  noCount: number;
  eligibleCount: number;
  isApproved: boolean;
  isDuplicate: boolean;
  decidedBy: 'majority' | 'tie_accepted' | 'tie_rejected' | 'empty' | 'no_voters';
  points: number;
}

export interface RoundPlayerSummary {
  playerId: string;
  playerName: string;
  avatarId: AvatarId;
  roundPoints: number;
  cumulativePoints: number;
  uniqueCount: number;
  duplicateCount: number;
  rejectedOrEmptyCount: number;
}

export interface RoundScoreResult {
  roundNumber: number;
  letter: string;
  scoredAt: number;
  evaluatedAnswers: Record<string, EvaluatedAnswer>;
  playerSummaries: RoundPlayerSummary[];
}

export interface RoundState {
  roundNumber: number;
  letter: string;
  durationSec: number;
  startedAt: number;
  endsAt: number;
  lockedAt: number | null;
  endedByPlayerId: string | null;
  endReason: RoundEndReason | null;
  status: 'playing' | 'reviewing' | 'scored';
  votingClosed: boolean;
  /** answerKey (`${playerId}::${categoryId}`) -> AnswerEntry */
  answers: Record<string, AnswerEntry>;
  /** answerKey -> { [voterId]: boolean } */
  votes: Record<string, AnswerVoteMap>;
  /** Eligible voter IDs snapshotted when review starts (all players in the round) */
  roundPlayerIds: string[];
  scoreResult: RoundScoreResult | null;
}

export interface RoomSettings {
  totalRounds: number;
  roundDurationSec: number;
  categories: Category[];
  scoringRules: ScoringRules;
}

export interface PublicRoomState {
  code: string;
  phase: RoomPhase;
  hostId: string;
  createdAt: number;
  updatedAt: number;
  usedLetters: string[];
  settings: RoomSettings;
  players: Player[];
  currentRound: RoundState | null;
  completedRounds: RoundScoreResult[];
  serverNow: number;
}

export interface MatchHistoryPlayer {
  playerId: string;
  name: string;
  avatarId: AvatarId;
  totalScore: number;
  rank: number;
  uniqueAnswers: number;
  duplicateAnswers: number;
}

export interface MatchHistoryRecord {
  id: string;
  roomCode: string;
  finishedAt: number;
  totalRounds: number;
  letters: string[];
  categoriesCount: number;
  winnerName: string;
  winnerScore: number;
  players: MatchHistoryPlayer[];
}

export interface SessionCredentials {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  transport?: 'ws' | 'firestore';
}

export interface PlayerProfile {
  name: string;
  avatarId: AvatarId;
}

export type ClientWSMessage =
  | { type: 'auth:subscribe'; roomCode: string; playerId: string; sessionToken: string }
  | { type: 'ping'; clientTime: number }
  | { type: 'player:toggle_ready' }
  | { type: 'player:update_profile'; name: string; avatarId: AvatarId }
  | { type: 'room:update_settings'; totalRounds?: number; categories?: Category[] }
  | { type: 'room:start_round' }
  | { type: 'round:sync_answers'; answers: Record<string, string> }
  | { type: 'round:autobus_complete'; answers: Record<string, string> }
  | { type: 'review:cast_vote'; answerKey: string; approve: boolean }
  | { type: 'review:cast_bulk_votes'; votes: Record<string, boolean> }
  | { type: 'review:finalize_voting' }
  | { type: 'room:claim_host' }
  | { type: 'room:next_round' }
  | { type: 'room:play_again' }
  | { type: 'room:leave' };

export type ServerWSMessage =
  | { type: 'room:state'; room: PublicRoomState }
  | { type: 'round:locked'; endedByPlayerId: string | null; endedByName: string | null; reason: RoundEndReason }
  | { type: 'pong'; clientTime: number; serverNow: number }
  | { type: 'room:left' }
  | { type: 'error'; code: string; message: string };

import type {
  QuestionCategoryId,
  QuestionDifficulty,
  QuestionType,
} from '../data/questions/types.ts';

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

export interface PlayerTitleBadge {
  highestTier: 'none' | 'bronze' | 'silver' | 'gold';
  equippedTitleId: 'fast' | 'knowledge' | 'bluffer' | null;
  equippedTitleName: string | null;
  equippedTitleTier: 'bronze' | 'silver' | 'gold' | null;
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
  titleBadge?: PlayerTitleBadge;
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
  endedByPlayerId?: string | null;
  endReason?: RoundEndReason | null;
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
  /** answerKey -> true when host manually marks an answer as duplicate (5 pts) */
  manualDuplicates?: Record<string, boolean>;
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

export interface ChallengeQuestionSnapshot {
  id: string;
  category: QuestionCategoryId;
  type: QuestionType;
  question: string;
  correctAnswer: string;
  acceptedAnswers?: string[];
  options?: [string, string, string];
  targetLetter?: string;
  difficulty: QuestionDifficulty;
  source: string;
}

export type ChallengeSubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface ChallengeSubmission {
  playerId: string;
  playerName: string;
  avatarId: AvatarId;
  answer: string;
  normalizedAnswer: string;
  submittedAt: number;
  order: number;
  status: ChallengeSubmissionStatus;
  reviewedAt: number | null;
}

export interface ActiveChallenge {
  id: string;
  afterRoundNumber: number;
  sequenceNumber: number;
  totalChallenges: number;
  question: ChallengeQuestionSnapshot;
  startedAt: number;
  status: 'active' | 'resolved';
  submissions: ChallengeSubmission[];
  winnerPlayerId: string | null;
  winnerPlayerName: string | null;
  pointsAwarded: number;
  pointsApplied: boolean;
  resolvedAt: number | null;
  resolutionReason: 'winner_approved' | 'no_correct_answer' | null;
}

export interface ChallengeHistoryEntry {
  id: string;
  afterRoundNumber: number;
  questionId: string;
  category: QuestionCategoryId;
  type: QuestionType;
  question: string;
  correctAnswer: string;
  winnerPlayerId: string | null;
  winnerPlayerName: string | null;
  winningAnswer: string | null;
  pointsAwarded: number;
  resolvedAt: number;
  resolutionReason: 'winner_approved' | 'no_correct_answer';
}

export interface ChallengeMatchState {
  totalChallenges: number;
  /** Secret schedule: round numbers after which a surprise challenge triggers (never displayed beforehand to players) */
  scheduledAfterRounds: number[];
  triggeredAfterRounds: number[];
  usedQuestionIds: string[];
  recentTypes: QuestionType[];
  recentCategories: QuestionCategoryId[];
  activeChallenge: ActiveChallenge | null;
  history: ChallengeHistoryEntry[];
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
  challengeState?: ChallengeMatchState;
  matchNumber?: number;
  titleAnnouncements?: TitleUnlockAnnouncement[];
  serverNow: number;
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
  | { type: 'review:set_duplicate'; answerKey: string; isDuplicate: boolean }
  | { type: 'review:finalize_voting' }
  | { type: 'room:claim_host' }
  | { type: 'room:next_round' }
  | { type: 'room:play_again' }
  | { type: 'room:leave' }
  | { type: 'challenge:submit_answer'; answer: string }
  | { type: 'challenge:review_submission'; playerId: string; approve: boolean }
  | { type: 'challenge:close_no_winner' }
  | { type: 'challenge:dismiss' };

export interface TitleUnlockAnnouncement {
  eventId: string;
  playerId: string;
  playerName: string;
  titleId: 'fast' | 'knowledge' | 'bluffer';
  titleName: string;
  newTier: 'bronze' | 'silver' | 'gold';
  tierAdjective: string;
  message: string;
  unlockedAt: number;
}

export type ServerWSMessage =
  | { type: 'room:state'; room: PublicRoomState }
  | { type: 'round:locked'; endedByPlayerId: string | null; endedByName: string | null; reason: RoundEndReason }
  | { type: 'title:unlocked'; announcement: TitleUnlockAnnouncement }
  | { type: 'pong'; clientTime: number; serverNow: number }
  | { type: 'room:left' }
  | { type: 'error'; code: string; message: string };

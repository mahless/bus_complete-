import type { AnswerEntry, AnswerVoteMap, RoundState, ScoringRules } from './types.ts';

export const DEFAULT_SCORING_RULES: ScoringRules = {
  uniqueValidPoints: 10,
  duplicateValidPoints: 5,
  rejectedOrEmptyPoints: 0,
  tieAcceptsAnswer: true,
};

export function makeAnswerKey(playerId: string, categoryId: string): string {
  return `${playerId}::${categoryId}`;
}

export function parseAnswerKey(answerKey: string): { playerId: string; categoryId: string } | null {
  const parts = answerKey.split('::');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { playerId: parts[0], categoryId: parts[1] };
}

export interface VoteEligibilityResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validates whether a player is allowed to approve/reject a given answer:
 * - Review must be open (round in 'reviewing' and !votingClosed)
 * - ONLY the room host (`voterId === hostId`) can approve or reject answers
 * - Answer must exist and be non-empty
 * - Host can review all players' answers (including their own) and toggle their decision before finalizing
 */
export function validateVoteAttempt(params: {
  round: RoundState;
  voterId: string;
  answerKey: string;
  hostId: string;
}): VoteEligibilityResult {
  const { round, voterId, answerKey, hostId } = params;

  if (round.status !== 'reviewing' || round.votingClosed) {
    return { allowed: false, reason: 'تم إغلاق مراجعة الإجابات لهذه الجولة.' };
  }

  if (!hostId || voterId !== hostId) {
    return { allowed: false, reason: 'فقط مضيف الغرفة يمكنه اعتماد أو رفض الإجابات.' };
  }

  const entry = round.answers[answerKey];
  if (!entry) {
    return { allowed: false, reason: 'الإجابة المطلوبة غير موجودة.' };
  }

  if (entry.isEmpty) {
    return { allowed: false, reason: 'الإجابة الفارغة تُحسب صفرًا تلقائيًا ولا تحتاج لاعتماد.' };
  }

  return { allowed: true };
}

export interface VoteTally {
  yesCount: number;
  noCount: number;
  eligibleCount: number;
  isApproved: boolean;
  decidedBy: 'majority' | 'tie_accepted' | 'tie_rejected' | 'empty' | 'no_voters';
}

/**
 * Evaluates a single answer strictly based on the room host's approval decision:
 * 1. Empty answer -> always rejected (0 points)
 * 2. Explicit host approval (`true`) -> approved
 * 3. Explicit host rejection (`false`) -> rejected (0 points)
 * 4. If host finalized without clicking on a specific non-empty answer -> falls back
 *    deterministically to starting-letter validity when `rules.tieAcceptsAnswer` is true.
 */
export function evaluateAnswerVotes(params: {
  entry: AnswerEntry;
  roundPlayerIds: string[];
  votesForAnswer: AnswerVoteMap | undefined;
  rules: ScoringRules;
  hostId?: string;
}): VoteTally {
  const { entry, votesForAnswer, rules, hostId } = params;

  if (entry.isEmpty || !entry.normalizedText) {
    return {
      yesCount: 0,
      noCount: 0,
      eligibleCount: 0,
      isApproved: false,
      decidedBy: 'empty',
    };
  }

  if (hostId && votesForAnswer && Object.prototype.hasOwnProperty.call(votesForAnswer, hostId)) {
    const approved = Boolean(votesForAnswer[hostId]);
    return {
      yesCount: approved ? 1 : 0,
      noCount: approved ? 0 : 1,
      eligibleCount: 1,
      isApproved: approved,
      decidedBy: 'majority',
    };
  }

  // Fallback if host finalized without explicitly marking this non-empty answer
  const approvedDefault = rules.tieAcceptsAnswer ? entry.startsWithLetter : false;
  return {
    yesCount: 0,
    noCount: 0,
    eligibleCount: hostId ? 1 : 0,
    isApproved: approvedDefault,
    decidedBy: approvedDefault ? 'tie_accepted' : 'tie_rejected',
  };
}

/**
 * Checks how many non-empty answers have been reviewed by the room host vs total non-empty answers.
 */
export function getVotingProgress(
  round: RoundState,
  hostId?: string,
): { castVotes: number; requiredVotes: number; isComplete: boolean } {
  let requiredVotes = 0;
  let castVotes = 0;

  for (const [answerKey, entry] of Object.entries(round.answers)) {
    if (entry.isEmpty) continue;
    requiredVotes += 1;

    const voteMap = round.votes[answerKey] ?? {};
    if (hostId && Object.prototype.hasOwnProperty.call(voteMap, hostId)) {
      castVotes += 1;
    }
  }

  return {
    castVotes,
    requiredVotes,
    isComplete: requiredVotes > 0 ? castVotes >= requiredVotes : true,
  };
}

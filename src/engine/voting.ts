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
 * Validates whether a player is allowed to cast a vote on a given answer:
 * - Voting must be open (round in 'reviewing' and !votingClosed)
 * - Answer must exist and be non-empty
 * - Voter must be a participant in this round
 * - Owner CANNOT vote on their own answer
 * - Voter CANNOT vote twice on the same answer
 */
export function validateVoteAttempt(params: {
  round: RoundState;
  voterId: string;
  answerKey: string;
}): VoteEligibilityResult {
  const { round, voterId, answerKey } = params;

  if (round.status !== 'reviewing' || round.votingClosed) {
    return { allowed: false, reason: 'تم إغلاق التصويت لهذه الجولة.' };
  }

  if (!round.roundPlayerIds.includes(voterId)) {
    return { allowed: false, reason: 'فقط لاعبو هذه الجولة يحق لهم التصويت.' };
  }

  const entry = round.answers[answerKey];
  if (!entry) {
    return { allowed: false, reason: 'الإجابة المطلوبة غير موجودة.' };
  }

  if (entry.isEmpty) {
    return { allowed: false, reason: 'الإجابة الفارغة تُحسب صفرًا تلقائيًا ولا تحتاج لتصويت.' };
  }

  if (entry.playerId === voterId) {
    return { allowed: false, reason: 'لا يمكنك التصويت على إجابتك الخاصة.' };
  }

  const existingVotes = round.votes[answerKey] ?? {};
  if (Object.prototype.hasOwnProperty.call(existingVotes, voterId)) {
    return { allowed: false, reason: 'لقد قمت بالتصويت على هذه الإجابة بالفعل.' };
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
 * Evaluates a single answer's votes using a deterministic, unified rule:
 * 1. Empty answer -> always rejected (0 points)
 * 2. Only votes from eligible voters (round participants excluding owner) are counted
 * 3. Majority rule: yesCount > noCount -> approved; noCount > yesCount -> rejected
 * 4. Tie or incomplete (0 votes cast when eligible > 0, or yesCount === noCount):
 *    - If 0 eligible voters (solo practice mode): approved if answer starts with target letter, else rejected
 *    - Otherwise follows `rules.tieAcceptsAnswer` (default true: accepted in player's favor when tied,
 *      provided the answer starts with the round's letter; if it does NOT start with the letter and received
 *      zero votes, we still honor explicit tieAcceptsAnswer for voted ties or check letter for 0 votes)
 */
export function evaluateAnswerVotes(params: {
  entry: AnswerEntry;
  roundPlayerIds: string[];
  votesForAnswer: AnswerVoteMap | undefined;
  rules: ScoringRules;
}): VoteTally {
  const { entry, roundPlayerIds, votesForAnswer, rules } = params;

  if (entry.isEmpty || !entry.normalizedText) {
    return {
      yesCount: 0,
      noCount: 0,
      eligibleCount: 0,
      isApproved: false,
      decidedBy: 'empty',
    };
  }

  const eligibleVoters = roundPlayerIds.filter((pid) => pid !== entry.playerId);
  const eligibleSet = new Set(eligibleVoters);

  let yesCount = 0;
  let noCount = 0;

  if (votesForAnswer) {
    for (const [voterId, approved] of Object.entries(votesForAnswer)) {
      if (!eligibleSet.has(voterId)) continue;
      if (approved) yesCount++;
      else noCount++;
    }
  }

  if (eligibleVoters.length === 0) {
    return {
      yesCount: 0,
      noCount: 0,
      eligibleCount: 0,
      isApproved: entry.startsWithLetter,
      decidedBy: 'no_voters',
    };
  }

  if (yesCount > noCount) {
    return {
      yesCount,
      noCount,
      eligibleCount: eligibleVoters.length,
      isApproved: true,
      decidedBy: 'majority',
    };
  }

  if (noCount > yesCount) {
    return {
      yesCount,
      noCount,
      eligibleCount: eligibleVoters.length,
      isApproved: false,
      decidedBy: 'majority',
    };
  }

  // Tie (including 0-0 incomplete voting): unified deterministic rule
  // If 0 votes were cast at all, accept if it starts with the target letter when tieAcceptsAnswer is true.
  const approvedOnTie = rules.tieAcceptsAnswer ? (yesCount === 0 ? entry.startsWithLetter : true) : false;

  return {
    yesCount,
    noCount,
    eligibleCount: eligibleVoters.length,
    isApproved: approvedOnTie,
    decidedBy: approvedOnTie ? 'tie_accepted' : 'tie_rejected',
  };
}

/**
 * Checks how many votes have been cast vs total expected votes across all non-empty answers.
 * Only counts currently-online round players if specified, or all round players.
 */
export function getVotingProgress(
  round: RoundState,
  activeVoterIds?: string[],
): { castVotes: number; requiredVotes: number; isComplete: boolean } {
  const voterPool = activeVoterIds
    ? round.roundPlayerIds.filter((id) => activeVoterIds.includes(id))
    : round.roundPlayerIds;

  let requiredVotes = 0;
  let castVotes = 0;

  for (const [answerKey, entry] of Object.entries(round.answers)) {
    if (entry.isEmpty) continue;
    const eligible = voterPool.filter((pid) => pid !== entry.playerId);
    requiredVotes += eligible.length;

    const voteMap = round.votes[answerKey] ?? {};
    for (const pid of eligible) {
      if (Object.prototype.hasOwnProperty.call(voteMap, pid)) {
        castVotes++;
      }
    }
  }

  return {
    castVotes,
    requiredVotes,
    isComplete: requiredVotes > 0 ? castVotes >= requiredVotes : true,
  };
}

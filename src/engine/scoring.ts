import type {
  EvaluatedAnswer,
  Player,
  RoundPlayerSummary,
  RoundScoreResult,
  RoundState,
  ScoringRules,
} from './types.ts';
import { DEFAULT_SCORING_RULES, evaluateAnswerVotes, makeAnswerKey } from './voting.ts';

/**
 * Independent, configurable Scoring Engine for «أوتوبيس كومبليت».
 *
 * Rules:
 * - Approved & unique normalized answer within its category -> rules.uniqueValidPoints (10)
 * - Approved & duplicated normalized answer across >= 2 players in same category -> rules.duplicateValidPoints (5)
 * - Rejected or empty answer -> rules.rejectedOrEmptyPoints (0)
 */
export function scoreRound(params: {
  round: RoundState;
  players: Player[];
  rules?: ScoringRules;
  hostId?: string;
  scoredAt?: number;
}): RoundScoreResult {
  const {
    round,
    players,
    rules = DEFAULT_SCORING_RULES,
    hostId = players.find((p) => p.isHost)?.id,
    scoredAt = Date.now(),
  } = params;

  // Step 1: Evaluate host approval decisions for every answer in the round
  const preliminary: Record<
    string,
    {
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
      decidedBy: EvaluatedAnswer['decidedBy'];
    }
  > = {};

  // Track frequency of normalized APPROVED answers per category
  const approvedFrequencyByCategory = new Map<string, Map<string, number>>();

  for (const [answerKey, entry] of Object.entries(round.answers)) {
    const tally = evaluateAnswerVotes({
      entry,
      roundPlayerIds: round.roundPlayerIds,
      votesForAnswer: round.votes[answerKey],
      rules,
      hostId,
    });

    preliminary[answerKey] = {
      answerKey,
      playerId: entry.playerId,
      categoryId: entry.categoryId,
      rawText: entry.rawText,
      normalizedText: entry.normalizedText,
      isEmpty: entry.isEmpty,
      startsWithLetter: entry.startsWithLetter,
      yesCount: tally.yesCount,
      noCount: tally.noCount,
      eligibleCount: tally.eligibleCount,
      isApproved: tally.isApproved,
      decidedBy: tally.decidedBy,
    };

    if (tally.isApproved && entry.normalizedText) {
      let catMap = approvedFrequencyByCategory.get(entry.categoryId);
      if (!catMap) {
        catMap = new Map<string, number>();
        approvedFrequencyByCategory.set(entry.categoryId, catMap);
      }
      catMap.set(entry.normalizedText, (catMap.get(entry.normalizedText) ?? 0) + 1);
    }
  }

  // Step 2: Assign final points based on approval + uniqueness
  const evaluatedAnswers: Record<string, EvaluatedAnswer> = {};
  const playerStats = new Map<
    string,
    { roundPoints: number; uniqueCount: number; duplicateCount: number; rejectedOrEmptyCount: number }
  >();

  for (const pid of round.roundPlayerIds) {
    playerStats.set(pid, {
      roundPoints: 0,
      uniqueCount: 0,
      duplicateCount: 0,
      rejectedOrEmptyCount: 0,
    });
  }

  for (const [answerKey, item] of Object.entries(preliminary)) {
    const freq = item.isApproved
      ? (approvedFrequencyByCategory.get(item.categoryId)?.get(item.normalizedText) ?? 0)
      : 0;
    const isManualDuplicate = Boolean(round.manualDuplicates?.[answerKey]);
    const isDuplicate = item.isApproved && (freq >= 2 || isManualDuplicate);
    const points = !item.isApproved
      ? rules.rejectedOrEmptyPoints
      : isDuplicate
        ? rules.duplicateValidPoints
        : rules.uniqueValidPoints;

    evaluatedAnswers[answerKey] = {
      ...item,
      isDuplicate,
      points,
    };

    const stats = playerStats.get(item.playerId);
    if (stats) {
      stats.roundPoints += points;
      if (!item.isApproved) {
        stats.rejectedOrEmptyCount += 1;
      } else if (isDuplicate) {
        stats.duplicateCount += 1;
      } else {
        stats.uniqueCount += 1;
      }
    }
  }

  // Step 3: Build sorted round player summaries with cumulative scores
  const playerById = new Map(players.map((p) => [p.id, p]));
  const playerSummaries: RoundPlayerSummary[] = round.roundPlayerIds
    .map((pid) => {
      const player = playerById.get(pid);
      const stats = playerStats.get(pid) ?? {
        roundPoints: 0,
        uniqueCount: 0,
        duplicateCount: 0,
        rejectedOrEmptyCount: 0,
      };
      const priorScore = player?.totalScore ?? 0;
      return {
        playerId: pid,
        playerName: player?.name ?? 'لاعب',
        avatarId: player?.avatarId ?? 'bus_captain',
        roundPoints: stats.roundPoints,
        cumulativePoints: priorScore + stats.roundPoints,
        uniqueCount: stats.uniqueCount,
        duplicateCount: stats.duplicateCount,
        rejectedOrEmptyCount: stats.rejectedOrEmptyCount,
      };
    })
    .sort((a, b) => {
      if (b.cumulativePoints !== a.cumulativePoints) {
        return b.cumulativePoints - a.cumulativePoints;
      }
      if (b.roundPoints !== a.roundPoints) {
        return b.roundPoints - a.roundPoints;
      }
      return b.uniqueCount - a.uniqueCount;
    });

  const fallbackDurationSec =
    typeof round.endsAt === 'number' && typeof round.startedAt === 'number'
      ? Math.max(0, Math.round((round.endsAt - round.startedAt) / 1000))
      : 0;
  const maxRoundSec = round.durationSec > 0 ? round.durationSec : fallbackDurationSec;
  const endedRemainingSec =
    round.endReason === 'autobus_complete' &&
    typeof round.endsAt === 'number' &&
    typeof round.lockedAt === 'number'
      ? Math.max(0, Math.min(maxRoundSec || Number.MAX_SAFE_INTEGER, Math.round((round.endsAt - round.lockedAt) / 1000)))
      : null;

  return {
    roundNumber: round.roundNumber,
    letter: round.letter,
    scoredAt,
    endedByPlayerId: round.endedByPlayerId,
    endReason: round.endReason,
    endedRemainingSec,
    evaluatedAnswers,
    playerSummaries,
  };
}

/**
 * Helper to detect duplicate normalized answers within a category during the Review phase
 * (before voting closes) so players can visually spot identical answers easily.
 */
export function findMatchingAnswerGroups(
  round: RoundState,
  categoryId: string,
): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const pid of round.roundPlayerIds) {
    const key = makeAnswerKey(pid, categoryId);
    const entry = round.answers[key];
    if (!entry || entry.isEmpty || !entry.normalizedText) continue;
    const list = groups.get(entry.normalizedText) ?? [];
    list.push(key);
    groups.set(entry.normalizedText, list);
  }
  return groups;
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMatchTitles } from './matchTitles.ts';
import { scoreRound } from './scoring.ts';
import type { EvaluatedAnswer, MatchTitleId, Player, RoundScoreResult, RoundState } from './types.ts';
import { makeAnswerKey } from './voting.ts';

function makePlayer(id: string, name: string): Player {
  return {
    id,
    name,
    avatarId: 'bus_captain',
    isHost: id === 'p1',
    isOnline: true,
    isReady: true,
    totalScore: 0,
    joinedAt: 1,
    lastSeenAt: 1,
  };
}

function makeCategories(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `c${i + 1}`,
    label: `فئة ${i + 1}`,
    isDefault: true,
  }));
}

type CellStatus = 'unique' | 'duplicate' | 'wrong' | 'empty';

function makeRound(params: {
  roundNumber: number;
  categories: { id: string }[];
  endReason?: 'autobus_complete' | 'timeout';
  endedByPlayerId?: string | null;
  endedRemainingSec?: number | null;
  matrix: Record<string, CellStatus[]>;
}): RoundScoreResult {
  const evaluatedAnswers: Record<string, EvaluatedAnswer> = {};
  for (const [playerId, statuses] of Object.entries(params.matrix)) {
    statuses.forEach((status, idx) => {
      const categoryId = params.categories[idx].id;
      const answerKey = makeAnswerKey(playerId, categoryId);
      evaluatedAnswers[answerKey] = {
        answerKey,
        playerId,
        categoryId,
        rawText: status === 'empty' ? '' : 'جواب',
        normalizedText: status === 'empty' ? '' : 'جواب',
        isEmpty: status === 'empty',
        startsWithLetter: status !== 'empty',
        yesCount: status === 'unique' || status === 'duplicate' ? 1 : 0,
        noCount: status === 'wrong' ? 1 : 0,
        eligibleCount: 1,
        isApproved: status === 'unique' || status === 'duplicate',
        isDuplicate: status === 'duplicate',
        decidedBy: status === 'empty' ? 'empty' : 'majority',
        points: status === 'unique' ? 10 : status === 'duplicate' ? 5 : 0,
      };
    });
  }

  return {
    roundNumber: params.roundNumber,
    letter: 'أ',
    scoredAt: params.roundNumber * 1000,
    endReason: params.endReason ?? 'timeout',
    endedByPlayerId: params.endedByPlayerId ?? null,
    endedRemainingSec: params.endedRemainingSec ?? null,
    evaluatedAnswers,
    playerSummaries: [],
  };
}

function getSelectedIds(summary: ReturnType<typeof computeMatchTitles>): MatchTitleId[] {
  return summary.titles.map((t) => t.id);
}

function getTitleWinners(summary: ReturnType<typeof computeMatchTitles>, id: MatchTitleId) {
  return summary.titles.find((t) => t.id === id)?.winners.map((w) => w.playerId) ?? [];
}

test('scoreRound records endedRemainingSec for autobus_complete and null for timeout', () => {
  const p1 = makePlayer('p1', 'أحمد');
  const baseRound: RoundState = {
    roundNumber: 1,
    letter: 'أ',
    durationSec: 120,
    startedAt: 1000,
    endsAt: 121000,
    lockedAt: 76000, // 45 seconds remaining
    endedByPlayerId: 'p1',
    endReason: 'autobus_complete',
    status: 'reviewing',
    votingClosed: true,
    answers: {},
    votes: {},
    roundPlayerIds: ['p1'],
    scoreResult: null,
  };

  const earlyResult = scoreRound({ round: baseRound, players: [p1], scoredAt: 125000 });
  assert.equal(earlyResult.endedRemainingSec, 45);

  const timeoutResult = scoreRound({
    round: { ...baseRound, endReason: 'timeout', lockedAt: 121000, endedByPlayerId: null },
    players: [p1],
    scoredAt: 125000,
  });
  assert.equal(timeoutResult.endedRemainingSec, null);
});

test('ineligible when fewer than 3 rounds or fewer than 2 players', () => {
  const categories = makeCategories(5);
  const twoRounds = [
    makeRound({
      roundNumber: 1,
      categories,
      matrix: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'], p2: ['wrong', 'wrong', 'wrong', 'empty', 'empty'] },
    }),
    makeRound({
      roundNumber: 2,
      categories,
      matrix: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'], p2: ['wrong', 'wrong', 'wrong', 'empty', 'empty'] },
    }),
  ];

  const underRounds = computeMatchTitles({
    code: 'ABCD',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'سارة')],
    settings: { totalRounds: 2, roundDurationSec: 120, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds: twoRounds,
  });
  assert.equal(underRounds.eligible, false);

  const soloMatch = computeMatchTitles({
    code: 'ABCD',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد')],
    settings: { totalRounds: 3, roundDurationSec: 120, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds: [
      ...twoRounds,
      makeRound({ roundNumber: 3, categories, matrix: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'] } }),
    ],
  });
  assert.equal(soloMatch.eligible, false);
});

test('fast blocks last-3-second cheese and picks highest valid remaining time with >= 60% approved', () => {
  const categories = makeCategories(5);
  const completedRounds = [
    // p1 pressed with only 3 seconds left -> disqualified from fast!
    makeRound({
      roundNumber: 1,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p1',
      endedRemainingSec: 3,
      matrix: {
        p1: ['unique', 'unique', 'unique', 'unique', 'unique'],
        p2: ['duplicate', 'duplicate', 'duplicate', 'empty', 'empty'],
      },
    }),
    // p2 pressed with 20s left and only 2/5 approved (40%) -> fails 60% threshold!
    makeRound({
      roundNumber: 2,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p2',
      endedRemainingSec: 20,
      matrix: {
        p1: ['unique', 'unique', 'unique', 'duplicate', 'wrong'],
        p2: ['duplicate', 'duplicate', 'wrong', 'wrong', 'empty'],
      },
    }),
    // p2 pressed with 38s left and 3/5 approved (60%, including duplicates!) -> WINS fast!
    makeRound({
      roundNumber: 3,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p2',
      endedRemainingSec: 38,
      matrix: {
        p1: ['duplicate', 'duplicate', 'duplicate', 'unique', 'empty'],
        p2: ['duplicate', 'duplicate', 'duplicate', 'wrong', 'empty'],
      },
    }),
  ];

  const summary = computeMatchTitles({
    code: 'FAST',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'كريم')],
    settings: { totalRounds: 3, roundDurationSec: 120, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds,
  });

  assert.equal(summary.eligible, true);
  assert.equal(summary.titles.length, 3);
  assert.deepEqual(getTitleWinners(summary, 'fast'), ['p2']);
  assert.equal(summary.titles.find((t) => t.id === 'fast')?.winners[0].metricValue, 38);
  assert.deepEqual(getTitleWinners(summary, 'joker'), ['p1']);
});

test('selects 3 titles dynamically and promotes carbon/sleepy when no mistakes exist', () => {
  const categories = makeCategories(5);
  // Zero wrong answers in the entire match; p2 has lots of empty slots and duplicates!
  const completedRounds = [
    makeRound({
      roundNumber: 1,
      categories,
      matrix: {
        p1: ['unique', 'unique', 'duplicate', 'duplicate', 'duplicate'],
        p2: ['duplicate', 'duplicate', 'duplicate', 'empty', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 2,
      categories,
      matrix: {
        p1: ['unique', 'duplicate', 'duplicate', 'empty', 'empty'],
        p2: ['duplicate', 'duplicate', 'empty', 'empty', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 3,
      categories,
      matrix: {
        p1: ['unique', 'duplicate', 'duplicate', 'empty', 'empty'],
        p2: ['duplicate', 'duplicate', 'empty', 'empty', 'empty'],
      },
    }),
  ];

  const summary = computeMatchTitles({
    code: 'FUN1',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'سارة')],
    settings: { totalRounds: 3, roundDurationSec: 120, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds,
  });

  // fast didn't qualify, bluffer didn't qualify -> joker + carbon + sleepy!
  assert.deepEqual(getSelectedIds(summary), ['joker', 'carbon', 'sleepy']);
  assert.deepEqual(getTitleWinners(summary, 'joker'), ['p1']);
  assert.deepEqual(getTitleWinners(summary, 'carbon'), ['p1', 'p2']); // both have 7 duplicates -> tie!
  assert.deepEqual(getTitleWinners(summary, 'sleepy'), ['p2']); // p2 has 8 empty vs p1's 4!
});

test('picks the strongest standout fun title when both fast and joker qualify', () => {
  const categories = makeCategories(5);
  const completedRounds = [
    makeRound({
      roundNumber: 1,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p1',
      endedRemainingSec: 50,
      matrix: {
        p1: ['unique', 'unique', 'unique', 'duplicate', 'empty'],
        p2: ['wrong', 'wrong', 'wrong', 'duplicate', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 2,
      categories,
      matrix: {
        p1: ['unique', 'unique', 'unique', 'unique', 'duplicate'],
        p2: ['wrong', 'wrong', 'wrong', 'wrong', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 3,
      categories,
      matrix: {
        p1: ['unique', 'unique', 'unique', 'unique', 'unique'],
        p2: ['wrong', 'wrong', 'empty', 'empty', 'empty'],
      },
    }),
  ];

  const summary = computeMatchTitles({
    code: 'MIX3',
    matchNumber: 2,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'يوسف')],
    settings: { totalRounds: 3, roundDurationSec: 120, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds,
  });

  // p1 wins fast & joker; bluffer (9 wrong) beats sleepy (5 empty) and carbon (2 dup)
  assert.deepEqual(getSelectedIds(summary), ['fast', 'joker', 'bluffer']);
  assert.deepEqual(getTitleWinners(summary, 'fast'), ['p1']);
  assert.deepEqual(getTitleWinners(summary, 'joker'), ['p1']);
  assert.deepEqual(getTitleWinners(summary, 'bluffer'), ['p2']);
  assert.equal(summary.matchId, 'MIX3:m2:3000');
});

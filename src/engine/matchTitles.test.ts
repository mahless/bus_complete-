import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMatchTitles } from './matchTitles.ts';
import type { EvaluatedAnswer, Player, RoundScoreResult } from './types.ts';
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
    evaluatedAnswers,
    playerSummaries: [],
  };
}

function getTitleWinners(summary: ReturnType<typeof computeMatchTitles>, id: 'fast' | 'knowledge' | 'bluffer') {
  return summary.titles.find((t) => t.id === id)?.winners.map((w) => w.playerId) ?? [];
}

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
    settings: { totalRounds: 2, roundDurationSec: 60, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds: twoRounds,
  });
  assert.equal(underRounds.eligible, false);

  const soloMatch = computeMatchTitles({
    code: 'ABCD',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد')],
    settings: { totalRounds: 3, roundDurationSec: 60, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds: [
      ...twoRounds,
      makeRound({ roundNumber: 3, categories, matrix: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'] } }),
    ],
  });
  assert.equal(soloMatch.eligible, false);
});

test('fast checks 70% unique-correct strictly in rounds where player pressed autobus', () => {
  const categories = makeCategories(10); // easy exact 70% boundary (7/10)
  const completedRounds = [
    // p1 pressed autobus twice but only 6/10 unique in each (60%) -> fails qualification
    makeRound({
      roundNumber: 1,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p1',
      matrix: {
        p1: ['unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'duplicate', 'wrong', 'wrong', 'empty'],
        p2: ['wrong', 'wrong', 'wrong', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 2,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p1',
      matrix: {
        p1: ['unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'duplicate', 'wrong', 'wrong', 'empty'],
        p2: ['empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'],
      },
    }),
    // p2 pressed once with exact 7/10 unique (70%) -> qualifies and wins over disqualified p1!
    makeRound({
      roundNumber: 3,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p2',
      matrix: {
        p1: ['unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'unique'],
        p2: ['unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'unique', 'wrong', 'wrong', 'empty'],
      },
    }),
  ];

  const summary = computeMatchTitles({
    code: 'FAST',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'كريم')],
    settings: { totalRounds: 3, roundDurationSec: 60, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds,
  });

  assert.equal(summary.eligible, true);
  assert.deepEqual(getTitleWinners(summary, 'fast'), ['p2']);
});

test('knowledge checks >= 50% exact boundary and bluffer requires >= 3 written wrong (ignores empty)', () => {
  const categories = makeCategories(2); // 3 rounds * 2 = 6 total slots -> 3/6 = exact 50%
  const completedRounds = [
    makeRound({
      roundNumber: 1,
      categories,
      matrix: {
        p1: ['unique', 'duplicate'],
        p2: ['wrong', 'empty'], // 1 wrong
      },
    }),
    makeRound({
      roundNumber: 2,
      categories,
      matrix: {
        p1: ['unique', 'wrong'],
        p2: ['wrong', 'empty'], // 2 wrong
      },
    }),
    makeRound({
      roundNumber: 3,
      categories,
      matrix: {
        p1: ['unique', 'wrong'], // p1 total: 3/6 unique (50%) & 2 written wrong
        p2: ['empty', 'empty'], // p2 total: 2 written wrong (empty doesn't count!)
      },
    }),
  ];

  const summary = computeMatchTitles({
    code: 'EDGE',
    matchNumber: 1,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'منى')],
    settings: { totalRounds: 3, roundDurationSec: 60, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds,
  });

  assert.deepEqual(getTitleWinners(summary, 'fast'), []);
  assert.deepEqual(getTitleWinners(summary, 'knowledge'), ['p1']);
  assert.deepEqual(getTitleWinners(summary, 'bluffer'), []);
});

test('ties share the title and one player can win multiple titles', () => {
  const categories = makeCategories(4); // 12 total slots
  const completedRounds = [
    makeRound({
      roundNumber: 1,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p1',
      matrix: {
        p1: ['unique', 'unique', 'unique', 'wrong'],
        p2: ['unique', 'unique', 'unique', 'wrong'],
        p3: ['wrong', 'wrong', 'wrong', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 2,
      categories,
      endReason: 'autobus_complete',
      endedByPlayerId: 'p1',
      matrix: {
        p1: ['unique', 'unique', 'unique', 'wrong'],
        p2: ['unique', 'unique', 'unique', 'wrong'],
        p3: ['wrong', 'wrong', 'empty', 'empty'],
      },
    }),
    makeRound({
      roundNumber: 3,
      categories,
      endReason: 'timeout',
      endedByPlayerId: null,
      matrix: {
        p1: ['unique', 'unique', 'unique', 'wrong'], // 9/12=75% unique, 2 autobus (75% each), 3 wrong
        p2: ['unique', 'unique', 'unique', 'wrong'], // 9/12=75% unique, 0 autobus, 3 wrong
        p3: ['empty', 'empty', 'empty', 'empty'], // 5 wrong -> bluffer!
      },
    }),
  ];

  const summary = computeMatchTitles({
    code: 'TIES',
    matchNumber: 2,
    players: [makePlayer('p1', 'أحمد'), makePlayer('p2', 'سارة'), makePlayer('p3', 'يوسف')],
    settings: { totalRounds: 3, roundDurationSec: 60, categories, scoringRules: { uniqueValidPoints: 10, duplicateValidPoints: 5, rejectedOrEmptyPoints: 0, tieAcceptsAnswer: true } },
    completedRounds,
  });

  // p1 wins BOTH fast and knowledge (shared with p2)
  assert.deepEqual(getTitleWinners(summary, 'fast'), ['p1']);
  assert.deepEqual(getTitleWinners(summary, 'knowledge'), ['p1', 'p2']);
  assert.deepEqual(getTitleWinners(summary, 'bluffer'), ['p3']);
  assert.equal(summary.matchId, 'TIES:m2:3000');
});

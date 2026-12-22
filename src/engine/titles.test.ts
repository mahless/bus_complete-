import test from 'node:test';
import assert from 'node:assert/strict';
import { TITLES_CONFIG } from '../data/titlesConfig.ts';
import {
  applyMatchQualificationToUser,
  buildPublicTitleBadge,
  buildTitleProgressEntry,
  createEmptyUserTitlesState,
  evaluatePlayerMatchForTitles,
  formatTitleAnnouncement,
  validateAndApplyEquipTitle,
} from './titles.ts';
import type { EvaluatedAnswer, Player, PublicRoomState, RoundScoreResult } from './types.ts';
import { makeAnswerKey } from './voting.ts';

function makePlayers(scores: number[]): Player[] {
  return scores.map((totalScore, i) => ({
    id: `p${i + 1}`,
    name: `لاعب ${i + 1}`,
    avatarId: 'bus_captain',
    isHost: i === 0,
    isOnline: true,
    isReady: true,
    totalScore,
    joinedAt: 1,
    lastSeenAt: 1,
  }));
}

function makeEval(
  playerId: string,
  categoryId: string,
  state: 'unique' | 'duplicate' | 'wrong' | 'empty',
): EvaluatedAnswer {
  return {
    answerKey: makeAnswerKey(playerId, categoryId),
    playerId,
    categoryId,
    rawText: state === 'empty' ? '' : 'إجابة',
    normalizedText: state === 'empty' ? '' : 'اجابه',
    isEmpty: state === 'empty',
    startsWithLetter: state !== 'wrong' && state !== 'empty',
    yesCount: state === 'unique' || state === 'duplicate' ? 1 : 0,
    noCount: state === 'wrong' ? 1 : 0,
    eligibleCount: 1,
    isApproved: state === 'unique' || state === 'duplicate',
    isDuplicate: state === 'duplicate',
    decidedBy: state === 'empty' ? 'empty' : 'majority',
    points: state === 'unique' ? 10 : state === 'duplicate' ? 5 : 0,
  };
}

function makeRoom(params: {
  phase?: PublicRoomState['phase'];
  playerScores: number[];
  categoriesCount: number;
  totalRounds: number;
  roundDefs: Array<{
    endedByPlayerId: string | null;
    endReason: 'autobus_complete' | 'timeout';
    /** playerId -> array of slot outcomes (length === categoriesCount) */
    slotsByPlayer: Record<string, Array<'unique' | 'duplicate' | 'wrong' | 'empty'>>;
  }>;
}): Pick<PublicRoomState, 'phase' | 'players' | 'settings' | 'completedRounds'> {
  const categories = Array.from({ length: params.categoriesCount }, (_, i) => ({
    id: `c${i + 1}`,
    label: `تصنيف ${i + 1}`,
    isDefault: true,
  }));
  const players = makePlayers(params.playerScores);

  const completedRounds: RoundScoreResult[] = params.roundDefs.map((rd, rIdx) => {
    const evaluatedAnswers: Record<string, EvaluatedAnswer> = {};
    for (const p of players) {
      const outcomes = rd.slotsByPlayer[p.id] ?? [];
      categories.forEach((cat, cIdx) => {
        const outcome = outcomes[cIdx] ?? 'empty';
        const key = makeAnswerKey(p.id, cat.id);
        evaluatedAnswers[key] = makeEval(p.id, cat.id, outcome);
      });
    }
    return {
      roundNumber: rIdx + 1,
      letter: 'أ',
      scoredAt: 1000 + rIdx,
      endedByPlayerId: rd.endedByPlayerId,
      endReason: rd.endReason,
      evaluatedAnswers,
      playerSummaries: [],
    };
  });

  return {
    phase: params.phase ?? 'finished',
    players,
    settings: {
      totalRounds: params.totalRounds,
      roundDurationSec: 120,
      categories,
      scoringRules: {
        uniqueValidPoints: 10,
        duplicateValidPoints: 5,
        rejectedOrEmptyPoints: 0,
        tieAcceptsAnswer: true,
      },
    },
    completedRounds,
  };
}

test('Titles config holds centralized exact thresholds (5 / 10 / 20 and min 3 players)', () => {
  assert.equal(TITLES_CONFIG.minPlayersPerMatch, 3);
  assert.equal(TITLES_CONFIG.titles.length, 3);
  for (const def of TITLES_CONFIG.titles) {
    assert.deepEqual(def.thresholds, { bronze: 5, silver: 10, gold: 20 });
  }
});

test('Matches with fewer than 3 players or incomplete rounds are never eligible', () => {
  const twoPlayers = makeRoom({
    playerScores: [100, 50],
    categoriesCount: 10,
    totalRounds: 1,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p1: Array(10).fill('unique'),
          p2: Array(10).fill('wrong'),
        },
      },
    ],
  });
  const res2 = evaluatePlayerMatchForTitles(twoPlayers, 'p1');
  assert.equal(res2.eligibleMatch, false);
  assert.equal(res2.reason, 'too_few_players');

  const notFinished = makeRoom({
    phase: 'results',
    playerScores: [100, 50, 20],
    categoriesCount: 10,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p1: Array(10).fill('unique'),
          p2: Array(10).fill('wrong'),
          p3: Array(10).fill('wrong'),
        },
      },
    ],
  });
  assert.equal(evaluatePlayerMatchForTitles(notFinished, 'p1').eligibleMatch, false);
  assert.equal(evaluatePlayerMatchForTitles(notFinished, 'p1').reason, 'not_finished');

  const missingRound = makeRoom({
    phase: 'finished',
    playerScores: [100, 50, 20],
    categoriesCount: 10,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p1: Array(10).fill('unique'),
          p2: Array(10).fill('wrong'),
          p3: Array(10).fill('wrong'),
        },
      },
    ],
  });
  assert.equal(evaluatePlayerMatchForTitles(missingRound, 'p1').reason, 'incomplete_rounds');
});

test('Fast title: exact 70% boundary, win requirement, and strict majority autobus press', () => {
  // 2 rounds x 5 slots = 10 total slots -> 7/10 = 70% exactly, pressed 2/2 (majority) -> QUALIFIES
  const fastExact = makeRoom({
    playerScores: [70, 30, 20],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p1: ['unique', 'unique', 'unique', 'unique', 'empty'],
        },
      },
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p1: ['unique', 'unique', 'unique', 'duplicate', 'wrong'],
        },
      },
    ],
  });
  const ok = evaluatePlayerMatchForTitles(fastExact, 'p1');
  assert.equal(ok.eligibleMatch, true);
  assert.deepEqual(ok.qualifiedTitleIds, ['fast']);

  // Tie in presses (1 of 2 rounds) -> NOT majority -> DOES NOT QUALIFY
  const tiedPresses = makeRoom({
    playerScores: [70, 30, 20],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'] },
      },
      {
        endedByPlayerId: 'p2',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'wrong', 'wrong'] },
      },
    ],
  });
  assert.equal(evaluatePlayerMatchForTitles(tiedPresses, 'p1').qualifiedTitleIds.includes('fast'), false);

  // Pressed majority before timeout, but 6/10 = 60% (< 70%) -> DOES NOT QUALIFY
  const below70 = makeRoom({
    playerScores: [65, 30, 20],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'duplicate', 'empty'] },
      },
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'wrong', 'wrong'] },
      },
    ],
  });
  assert.equal(evaluatePlayerMatchForTitles(below70, 'p1').qualifiedTitleIds.includes('fast'), false);

  // 100% unique + majority autobus, but LOST the match -> DOES NOT QUALIFY for fast or knowledge
  const lostMatch = makeRoom({
    playerScores: [70, 90, 20],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: Array(5).fill('unique') },
      },
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: Array(5).fill('unique') },
      },
    ],
  });
  assert.deepEqual(evaluatePlayerMatchForTitles(lostMatch, 'p1').qualifiedTitleIds, []);
});

test('Knowledge title: exact 90% boundary (empty slots count in denominator and are not correct)', () => {
  // 2 rounds x 5 slots = 10 slots; 9 unique + 1 empty -> 90% -> QUALIFIES for knowledge (even without autobus press!)
  const knowledge90 = makeRoom({
    playerScores: [90, 40, 30],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: null,
        endReason: 'timeout',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'] },
      },
      {
        endedByPlayerId: null,
        endReason: 'timeout',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'unique', 'empty'] },
      },
    ],
  });
  assert.deepEqual(evaluatePlayerMatchForTitles(knowledge90, 'p1').qualifiedTitleIds, ['knowledge']);

  // 8 unique + 1 duplicate + 1 empty -> 8/10 = 80% -> NOT knowledge
  const knowledge80 = makeRoom({
    playerScores: [85, 40, 30],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: null,
        endReason: 'timeout',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'unique', 'unique'] },
      },
      {
        endedByPlayerId: null,
        endReason: 'timeout',
        slotsByPlayer: { p1: ['unique', 'unique', 'unique', 'duplicate', 'empty'] },
      },
    ],
  });
  assert.deepEqual(evaluatePlayerMatchForTitles(knowledge80, 'p1').qualifiedTitleIds, []);

  // Winner with 10/10 unique AND pressed majority autobus -> QUALIFIES for BOTH fast AND knowledge!
  const both = makeRoom({
    playerScores: [100, 20, 10],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p1: Array(5).fill('unique') },
      },
      {
        endedByPlayerId: null,
        endReason: 'timeout',
        slotsByPlayer: { p1: Array(5).fill('unique') },
      },
    ],
  });
  // Wait: 1/2 is NOT majority for fast! Only knowledge qualifies.
  assert.deepEqual(evaluatePlayerMatchForTitles(both, 'p1').qualifiedTitleIds, ['knowledge']);

  both.completedRounds[1].endReason = 'autobus_complete';
  both.completedRounds[1].endedByPlayerId = 'p1';
  assert.deepEqual(evaluatePlayerMatchForTitles(both, 'p1').qualifiedTitleIds, ['fast', 'knowledge']);
});

test('Bluffer title: >= 80% wrong, ZERO empty slots, win not required', () => {
  // Loser p3 fills all 10 slots, 8 wrong + 2 duplicate -> 80% wrong, 0 empty -> QUALIFIES
  const bluffer80 = makeRoom({
    playerScores: [100, 50, 10],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p3: ['wrong', 'wrong', 'wrong', 'wrong', 'wrong'],
        },
      },
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: {
          p3: ['wrong', 'wrong', 'wrong', 'duplicate', 'duplicate'],
        },
      },
    ],
  });
  assert.deepEqual(evaluatePlayerMatchForTitles(bluffer80, 'p3').qualifiedTitleIds, ['bluffer']);

  // 9 wrong + 1 empty -> DISQUALIFIED because of empty slot!
  const withEmpty = makeRoom({
    playerScores: [100, 50, 0],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p3: ['wrong', 'wrong', 'wrong', 'wrong', 'wrong'] },
      },
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p3: ['wrong', 'wrong', 'wrong', 'wrong', 'empty'] },
      },
    ],
  });
  assert.deepEqual(evaluatePlayerMatchForTitles(withEmpty, 'p3').qualifiedTitleIds, []);

  // 7 wrong + 3 unique (0 empty) -> 70% (< 80%) -> DISQUALIFIED
  const below80 = makeRoom({
    playerScores: [100, 50, 30],
    categoriesCount: 5,
    totalRounds: 2,
    roundDefs: [
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p3: ['wrong', 'wrong', 'wrong', 'wrong', 'wrong'] },
      },
      {
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        slotsByPlayer: { p3: ['wrong', 'wrong', 'unique', 'unique', 'unique'] },
      },
    ],
  });
  assert.deepEqual(evaluatePlayerMatchForTitles(below80, 'p3').qualifiedTitleIds, []);
});

test('Cumulative non-consecutive progression, idempotency, unlock events, and equip validation', () => {
  let user = createEmptyUserTitlesState('uid_ahmed', 100);
  // Cannot equip locked title
  const lockedEquip = validateAndApplyEquipTitle(user, 'fast');
  assert.equal(lockedEquip.ok, false);

  // Apply 4 qualifying matches + 2 non-qualifying in between
  for (let i = 1; i <= 4; i++) {
    const r = applyMatchQualificationToUser({
      current: user,
      matchId: `m_${i}`,
      qualifiedTitleIds: ['fast'],
      nowMs: 100 + i,
    });
    user = r.next;
    assert.equal(r.unlocked.length, 0);
  }
  const nonQual = applyMatchQualificationToUser({
    current: user,
    matchId: 'm_miss',
    qualifiedTitleIds: [],
  });
  user = nonQual.next;
  assert.equal(user.counts.fast, 4);

  // Duplicate matchId must be ignored completely!
  const dup = applyMatchQualificationToUser({
    current: user,
    matchId: 'm_2',
    qualifiedTitleIds: ['fast'],
  });
  assert.equal(dup.wasDuplicate, true);
  assert.equal(dup.next.counts.fast, 4);

  // 5th qualifying match unlocks BRONZE
  const bronze = applyMatchQualificationToUser({
    current: user,
    matchId: 'm_5',
    qualifiedTitleIds: ['fast'],
  });
  user = bronze.next;
  assert.equal(user.tiers.fast, 'bronze');
  assert.equal(user.highestTier, 'bronze');
  assert.equal(bronze.unlocked.length, 1);
  assert.equal(bronze.unlocked[0].newTier, 'bronze');
  assert.equal(formatTitleAnnouncement('أحمد', 'fast', 'gold'), 'أحمد حصل على لقب السريع الذهبي');

  // Now equip works
  const equipOk = validateAndApplyEquipTitle(user, 'fast');
  assert.equal(equipOk.ok, true);
  if (equipOk.ok) {
    user = equipOk.next;
  }
  assert.equal(buildPublicTitleBadge(user).equippedTitleName, 'السريع');
  assert.equal(buildPublicTitleBadge(user).highestTier, 'bronze');

  // Reach silver (10) and gold (20)
  for (let i = 6; i <= 20; i++) {
    const res = applyMatchQualificationToUser({
      current: user,
      matchId: `m_${i}`,
      qualifiedTitleIds: ['fast'],
    });
    user = res.next;
    if (i === 10) assert.equal(res.unlocked[0]?.newTier, 'silver');
    if (i === 20) assert.equal(res.unlocked[0]?.newTier, 'gold');
  }
  assert.equal(user.highestTier, 'gold');
  const prog = buildTitleProgressEntry('fast', user.counts.fast);
  assert.equal(prog.tier, 'gold');
  assert.equal(prog.progressRatio, 1);
});

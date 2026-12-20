import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doesAnswerStartWithLetter,
  normalizeArabicAnswer,
  PLAYABLE_ARABIC_LETTERS,
  pickNextArabicLetter,
  pickRandomArabicLetter,
  sanitizeUsedLetters,
} from './arabic';
import {
  addCustomCategory,
  cloneDefaultCategories,
  removeCategory,
  updateCategoryLabel,
  validateCategoriesList,
} from './categories';
import { findMatchingAnswerGroups, scoreRound } from './scoring';
import type { Player, RoundState } from './types';
import {
  DEFAULT_SCORING_RULES,
  evaluateAnswerVotes,
  getVotingProgress,
  makeAnswerKey,
  validateVoteAttempt,
} from './voting';

test('Arabic normalization equates Alef, Teh Marbuta, Alef Maksura, and strips diacritics', () => {
  assert.equal(normalizeArabicAnswer('أحمد'), normalizeArabicAnswer('احمد'));
  assert.equal(normalizeArabicAnswer('إِبْرَاهِيم'), normalizeArabicAnswer('ابراهيم'));
  assert.equal(normalizeArabicAnswer('قطّة'), normalizeArabicAnswer('قطه'));
  assert.equal(normalizeArabicAnswer('مُوسَى'), normalizeArabicAnswer('موسي'));
  assert.equal(normalizeArabicAnswer('  أسد   أفريقي  '), 'اسد افريقي');
});

test('Starting-letter validation handles Arabic letter variants accurately', () => {
  assert.equal(doesAnswerStartWithLetter('أحمد', 'أ'), true);
  assert.equal(doesAnswerStartWithLetter('إبراهيم', 'أ'), true);
  assert.equal(doesAnswerStartWithLetter('آسيا', 'أ'), true);
  assert.equal(doesAnswerStartWithLetter('محمد', 'أ'), false);
  assert.equal(doesAnswerStartWithLetter('', 'أ'), false);
});

test('pickRandomArabicLetter avoids previously used letters', () => {
  const used = ['أ', 'ب', 'ت', 'ث', 'ج'];
  const picked = pickRandomArabicLetter(used, () => 0);
  assert.equal(picked, 'ح');
});

test('pickNextArabicLetter cycles all 26 letters without repeats and excludes last letter on reset', () => {
  let used: string[] = [];
  const seen: string[] = [];
  for (let i = 0; i < PLAYABLE_ARABIC_LETTERS.length; i++) {
    const result = pickNextArabicLetter(used);
    assert.equal(seen.includes(result.letter), false, `Letter ${result.letter} repeated early`);
    seen.push(result.letter);
    used = result.nextUsedLetters;
  }
  assert.equal(seen.length, PLAYABLE_ARABIC_LETTERS.length);
  assert.equal(used.length, PLAYABLE_ARABIC_LETTERS.length);

  // When exhausted, reset starts with [newLetter] and never repeats the immediately preceding letter
  const lastLetter = used[used.length - 1];
  for (let trial = 0; trial < 20; trial++) {
    const resetResult = pickNextArabicLetter(used);
    assert.notEqual(resetResult.letter, lastLetter);
    assert.deepEqual(resetResult.nextUsedLetters, [resetResult.letter]);
  }
});

test('sanitizeUsedLetters normalizes variants, removes duplicates, and drops invalid values', () => {
  const cleaned = sanitizeUsedLetters(['ا', 'أ', 'إ', 'ب', 'invalid', 123, '', 'م', 'ب', 'ة']);
  assert.deepEqual(cleaned, ['أ', 'ب', 'م', 'ه']);
  assert.deepEqual(sanitizeUsedLetters(null), []);
});

test('Categories CRUD validates duplicates, edits, and minimum bounds', () => {
  const defaults = cloneDefaultCategories();
  assert.equal(defaults.length, 6);

  const dup = addCustomCategory(defaults, 'ولد');
  assert.equal(dup.ok, false);

  const added = addCustomCategory(defaults, 'أكلة', () => 'cat_food');
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.equal(added.categories.length, 7);

  const updated = updateCategoryLabel(added.categories, 'cat_food', 'أكلات');
  assert.equal(updated.ok, true);
  if (!updated.ok) return;
  assert.equal(updated.categories.find((c) => c.id === 'cat_food')?.label, 'أكلات');

  const removed = removeCategory(updated.categories, 'cat_food');
  assert.equal(removed.ok, true);

  const invalidTooFew = validateCategoriesList([defaults[0]]);
  assert.equal(invalidTooFew.valid, false);
});

function buildSampleRound(): { round: RoundState; players: Player[] } {
  const players: Player[] = [
    {
      id: 'p1',
      name: 'حازم',
      avatarId: 'bus_captain',
      isHost: true,
      isOnline: true,
      isReady: true,
      totalScore: 20,
      joinedAt: 1,
      lastSeenAt: 1,
    },
    {
      id: 'p2',
      name: 'سارة',
      avatarId: 'jasmine',
      isHost: false,
      isOnline: true,
      isReady: true,
      totalScore: 15,
      joinedAt: 2,
      lastSeenAt: 2,
    },
    {
      id: 'p3',
      name: 'عمر',
      avatarId: 'falcon',
      isHost: false,
      isOnline: true,
      isReady: true,
      totalScore: 10,
      joinedAt: 3,
      lastSeenAt: 3,
    },
  ];

  const k1Boy = makeAnswerKey('p1', 'cat_boy');
  const k2Boy = makeAnswerKey('p2', 'cat_boy');
  const k3Boy = makeAnswerKey('p3', 'cat_boy');
  const k1Animal = makeAnswerKey('p1', 'cat_animal');
  const k2Animal = makeAnswerKey('p2', 'cat_animal');
  const k3Animal = makeAnswerKey('p3', 'cat_animal');

  const round: RoundState = {
    roundNumber: 2,
    letter: 'أ',
    durationSec: 200,
    startedAt: 1000,
    endsAt: 201000,
    lockedAt: 50000,
    endedByPlayerId: 'p1',
    endReason: 'autobus_complete',
    status: 'reviewing',
    votingClosed: false,
    roundPlayerIds: ['p1', 'p2', 'p3'],
    answers: {
      // Duplicate with Alef variant: أحمد vs احمد -> both approved -> 5 pts each
      [k1Boy]: {
        playerId: 'p1',
        categoryId: 'cat_boy',
        rawText: 'أحمد',
        normalizedText: normalizeArabicAnswer('أحمد'),
        isEmpty: false,
        startsWithLetter: true,
        updatedAt: 2000,
      },
      [k2Boy]: {
        playerId: 'p2',
        categoryId: 'cat_boy',
        rawText: 'احمد',
        normalizedText: normalizeArabicAnswer('احمد'),
        isEmpty: false,
        startsWithLetter: true,
        updatedAt: 2000,
      },
      // Unique valid answer: أمير -> 10 pts
      [k3Boy]: {
        playerId: 'p3',
        categoryId: 'cat_boy',
        rawText: 'أمير',
        normalizedText: normalizeArabicAnswer('أمير'),
        isEmpty: false,
        startsWithLetter: true,
        updatedAt: 2000,
      },
      // Rejected answer by majority -> 0 pts
      [k1Animal]: {
        playerId: 'p1',
        categoryId: 'cat_animal',
        rawText: 'أرنب فضائي',
        normalizedText: normalizeArabicAnswer('أرنب فضائي'),
        isEmpty: false,
        startsWithLetter: true,
        updatedAt: 2000,
      },
      // Empty answer -> 0 pts
      [k2Animal]: {
        playerId: 'p2',
        categoryId: 'cat_animal',
        rawText: '',
        normalizedText: '',
        isEmpty: true,
        startsWithLetter: false,
        updatedAt: 2000,
      },
      // Tie vote (1 yes, 1 no) -> accepted under unified tie rule -> unique -> 10 pts
      [k3Animal]: {
        playerId: 'p3',
        categoryId: 'cat_animal',
        rawText: 'أسد',
        normalizedText: normalizeArabicAnswer('أسد'),
        isEmpty: false,
        startsWithLetter: true,
        updatedAt: 2000,
      },
    },
    votes: {
      [k1Boy]: { p1: true },
      [k2Boy]: { p1: true },
      [k3Boy]: { p1: true },
      [k1Animal]: { p1: false },
      [k3Animal]: { p1: true, p2: false }, // p2 non-host vote must be ignored; p1 host approved
    },
    scoreResult: null,
  };

  return { round, players };
}

test('Review engine restricts approval strictly to room host, allows host toggles, and blocks empty/closed', () => {
  const { round } = buildSampleRound();

  // Non-host guest cannot approve or reject any answer
  const guestVote = validateVoteAttempt({
    round,
    voterId: 'p2',
    answerKey: makeAnswerKey('p1', 'cat_boy'),
    hostId: 'p1',
  });
  assert.equal(guestVote.allowed, false);

  // Host CAN review all non-empty answers including their own and toggle existing decision
  const hostOwnToggle = validateVoteAttempt({
    round,
    voterId: 'p1',
    answerKey: makeAnswerKey('p1', 'cat_boy'),
    hostId: 'p1',
  });
  assert.equal(hostOwnToggle.allowed, true);

  const hostGuestApprove = validateVoteAttempt({
    round,
    voterId: 'p1',
    answerKey: makeAnswerKey('p2', 'cat_boy'),
    hostId: 'p1',
  });
  assert.equal(hostGuestApprove.allowed, true);

  // Empty answer cannot be reviewed
  const emptyVote = validateVoteAttempt({
    round,
    voterId: 'p1',
    answerKey: makeAnswerKey('p2', 'cat_animal'),
    hostId: 'p1',
  });
  assert.equal(emptyVote.allowed, false);

  // Closed review blocks even the host
  round.votingClosed = true;
  const closedVote = validateVoteAttempt({
    round,
    voterId: 'p1',
    answerKey: makeAnswerKey('p1', 'cat_boy'),
    hostId: 'p1',
  });
  assert.equal(closedVote.allowed, false);
});

test('Host review progress and host-only evaluation ignore non-host votes', () => {
  const { round } = buildSampleRound();
  const progress = getVotingProgress(round, 'p1');
  // 5 non-empty answers total, all 5 reviewed by host p1
  assert.equal(progress.requiredVotes, 5);
  assert.equal(progress.castVotes, 5);
  assert.equal(progress.isComplete, true);

  // Even though p2 voted false, host p1 approved -> approved
  const hostEval = evaluateAnswerVotes({
    entry: round.answers[makeAnswerKey('p3', 'cat_animal')],
    roundPlayerIds: round.roundPlayerIds,
    votesForAnswer: round.votes[makeAnswerKey('p3', 'cat_animal')],
    rules: DEFAULT_SCORING_RULES,
    hostId: 'p1',
  });
  assert.equal(hostEval.isApproved, true);
  assert.equal(hostEval.yesCount, 1);
  assert.equal(hostEval.noCount, 0);
});

test('Scoring engine awards 10 unique, 5 normalized duplicate, and 0 rejected/empty based on host decisions', () => {
  const { round, players } = buildSampleRound();

  // Matching groups detect أحمد and احمد as identical
  const groups = findMatchingAnswerGroups(round, 'cat_boy');
  assert.equal(groups.get(normalizeArabicAnswer('أحمد'))?.length, 2);

  const result = scoreRound({
    round,
    players,
    rules: DEFAULT_SCORING_RULES,
    hostId: 'p1',
    scoredAt: 99999,
  });

  // p1: duplicate boy (5) + host-rejected animal (0) = 5 round pts -> 25 cumulative
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p1', 'cat_boy')].points, 5);
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p1', 'cat_boy')].isDuplicate, true);
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p1', 'cat_animal')].points, 0);

  // p2: duplicate boy (5) + empty animal (0) = 5 round pts -> 20 cumulative
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p2', 'cat_boy')].points, 5);
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p2', 'cat_animal')].points, 0);

  // p3: unique boy (10) + host-approved unique animal (10) = 20 round pts -> 30 cumulative (1st place!)
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p3', 'cat_boy')].points, 10);
  assert.equal(result.evaluatedAnswers[makeAnswerKey('p3', 'cat_animal')].points, 10);

  assert.equal(result.playerSummaries[0].playerId, 'p3');
  assert.equal(result.playerSummaries[0].cumulativePoints, 30);
  assert.equal(result.playerSummaries[1].playerId, 'p1');
  assert.equal(result.playerSummaries[1].cumulativePoints, 25);
  assert.equal(result.playerSummaries[2].playerId, 'p2');
  assert.equal(result.playerSummaries[2].cumulativePoints, 20);
});

test('Manual duplicate override awards 5 duplicate points on approved answers and 0 when rejected', () => {
  const { round, players } = buildSampleRound();
  const p3BoyKey = makeAnswerKey('p3', 'cat_boy');
  const p1AnimalKey = makeAnswerKey('p1', 'cat_animal');

  round.manualDuplicates = {
    [p3BoyKey]: true, // Previously unique (10 pts) -> should become duplicate (5 pts)
    [p1AnimalKey]: true, // Rejected by host (0 pts) -> must stay 0 pts
  };

  const result = scoreRound({
    round,
    players,
    rules: DEFAULT_SCORING_RULES,
    hostId: 'p1',
    scoredAt: 100000,
  });

  assert.equal(result.evaluatedAnswers[p3BoyKey].isDuplicate, true);
  assert.equal(result.evaluatedAnswers[p3BoyKey].points, 5);
  assert.equal(result.evaluatedAnswers[p1AnimalKey].isApproved, false);
  assert.equal(result.evaluatedAnswers[p1AnimalKey].isDuplicate, false);
  assert.equal(result.evaluatedAnswers[p1AnimalKey].points, 0);

  const p3Summary = result.playerSummaries.find((s) => s.playerId === 'p3');
  assert.equal(p3Summary?.duplicateCount, 1);
  assert.equal(p3Summary?.uniqueCount, 1);
  assert.equal(p3Summary?.roundPoints, 15);
});

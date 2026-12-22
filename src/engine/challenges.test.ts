import test from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import {
  GEOGRAPHY_QUESTIONS,
  ISLAMIC_QUESTIONS,
  QUESTION_BANK,
  SCIENCE_QUESTIONS,
} from '../data/questions/index.ts';
import { doesAnswerStartWithLetter, normalizeArabicAnswer } from './arabic.ts';
import {
  applyChallengeSubmission,
  applyHostChallengeDecision,
  CHALLENGE_POINTS,
  closeChallengeWithoutWinner,
  createInitialChallengeMatchState,
  ensureChallengeStateForMatch,
  evaluateChallengeAnswerHint,
  generateChallengeSchedule,
  getChallengeCountForRounds,
  getNextPendingSubmission,
  pickNextChallengeQuestion,
  shouldTriggerChallengeAfterRound,
  triggerSurpriseChallengeInPlace,
} from './challenges.ts';
import { RoomManager } from '../server/roomManager.ts';
import type { PublicRoomState } from './types.ts';
import { makeAnswerKey } from './voting.ts';

function startsWithTargetLetterFlexible(answer: string, targetLetter: string): boolean {
  if (doesAnswerStartWithLetter(answer, targetLetter)) return true;
  const trimmed = answer.trim();
  if (trimmed.startsWith('ال') && trimmed.length > 3) {
    if (doesAnswerStartWithLetter(trimmed.slice(2), targetLetter)) return true;
  }
  const prefixes = ['نهر ', 'سورة ', 'بحيرة ', 'بحر ', 'جبال ', 'جبل ', 'مضيق ', 'شبه جزيرة ', 'صحراء ', 'خليج ', 'شلالات ', 'غزوة ', 'معركة ', 'موقعة ', 'صلح ', 'غار ', 'بيعة ', 'قانون ', 'مبدأ ', 'حزام ', 'ثابت ', 'جهاز ', 'خلايا ', 'درجة ', 'دورة ', 'وحدة ', 'فيتامين ', 'موجات ', 'الإمام '];
  for (const prefix of prefixes) {
    if (trimmed.startsWith(prefix)) {
      const rest = trimmed.slice(prefix.length).trim();
      if (doesAnswerStartWithLetter(rest, targetLetter)) return true;
      if (rest.startsWith('ال') && rest.length > 3 && doesAnswerStartWithLetter(rest.slice(2), targetLetter)) {
        return true;
      }
    }
  }
  return false;
}

function createMockSocket(): { ws: WebSocket; sent: unknown[] } {
  const sent: unknown[] = [];
  const ws = {
    OPEN: 1,
    readyState: 1,
    send(payload: string) {
      sent.push(JSON.parse(payload));
    },
    close() {
      // no-op
    },
  } as unknown as WebSocket;
  return { ws, sent };
}

test('Question bank contains 540 verified unique Arabic questions (180 per domain)', () => {
  assert.equal(GEOGRAPHY_QUESTIONS.length, 180);
  assert.equal(SCIENCE_QUESTIONS.length, 180);
  assert.equal(ISLAMIC_QUESTIONS.length, 180);
  assert.equal(QUESTION_BANK.length, 540);

  const ids = new Set<string>();
  const normalizedPrompts = new Set<string>();
  const validCategories = new Set(['geography', 'science', 'islamic']);
  const validTypes = new Set(['open_letter', 'multiple_choice', 'direct_answer', 'recall_example']);
  const validDiffs = new Set(['easy', 'medium', 'hard']);
  const forbiddenPrefixHacks = ['سلطنة عمان', 'جمهورية التشيك'];

  for (const catQuestions of [GEOGRAPHY_QUESTIONS, SCIENCE_QUESTIONS, ISLAMIC_QUESTIONS]) {
    const typeCounts: Record<string, number> = {};
    for (const q of catQuestions) {
      assert.equal(ids.has(q.id), false, `Duplicate question ID: ${q.id}`);
      ids.add(q.id);

      const normPrompt = normalizeArabicAnswer(q.question);
      assert.ok(normPrompt.length >= 8, `Question text too short: ${q.id}`);
      assert.equal(normalizedPrompts.has(normPrompt), false, `Duplicate prompt text: ${q.id}`);
      normalizedPrompts.add(normPrompt);

      assert.ok(validCategories.has(q.category), `Invalid category on ${q.id}`);
      assert.ok(validTypes.has(q.type), `Invalid type on ${q.id}`);
      assert.ok(validDiffs.has(q.difficulty), `Invalid difficulty on ${q.id}`);
      assert.ok(q.correctAnswer.trim().length > 0, `Empty correctAnswer on ${q.id}`);
      assert.ok(q.source.trim().length > 0, `Empty source on ${q.id}`);

      typeCounts[q.type] = (typeCounts[q.type] ?? 0) + 1;

      if (q.type === 'multiple_choice') {
        assert.ok(Array.isArray(q.options) && q.options.length === 3, `MC options must be 3 on ${q.id}`);
        assert.equal(new Set(q.options.map((o) => normalizeArabicAnswer(o))).size, 3, `MC options must be distinct on ${q.id}`);
        assert.ok(q.options.includes(q.correctAnswer), `MC correctAnswer not in options on ${q.id}`);
      } else if (q.type === 'open_letter') {
        assert.ok(q.targetLetter && q.targetLetter.trim().length >= 1, `Missing targetLetter on ${q.id}`);
        assert.ok(Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length >= 1, `Missing acceptedAnswers on ${q.id}`);
        assert.equal(
          q.acceptedAnswers.some((a) => normalizeArabicAnswer(a) === normalizeArabicAnswer(q.correctAnswer)),
          true,
          `correctAnswer "${q.correctAnswer}" missing from acceptedAnswers on ${q.id}`,
        );
        for (const ans of q.acceptedAnswers) {
          assert.equal(
            forbiddenPrefixHacks.includes(ans.trim()),
            false,
            `open_letter answer "${ans}" relies on a forbidden prefix hack on ${q.id}`,
          );
          assert.equal(
            startsWithTargetLetterFlexible(ans, q.targetLetter),
            true,
            `open_letter accepted answer "${ans}" does not start with "${q.targetLetter}" on ${q.id}`,
          );
        }
      } else {
        assert.ok(
          Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length >= 1,
          `Missing acceptedAnswers on ${q.id}`,
        );
        assert.equal(
          q.acceptedAnswers.some((a) => normalizeArabicAnswer(a) === normalizeArabicAnswer(q.correctAnswer)),
          true,
          `correctAnswer "${q.correctAnswer}" missing from acceptedAnswers on ${q.id}`,
        );
      }
    }

    assert.equal(typeCounts.multiple_choice, 65);
    assert.equal(typeCounts.direct_answer, 55);
    assert.equal(typeCounts.open_letter, 35);
    assert.equal(typeCounts.recall_example, 25);
  }
});

test('Challenge schedule strictly alternates every other round (1, 3, 5, ...) regardless of total rounds', () => {
  assert.equal(getChallengeCountForRounds(1), 0);
  assert.equal(getChallengeCountForRounds(2), 1);
  assert.equal(getChallengeCountForRounds(3), 1);
  assert.equal(getChallengeCountForRounds(4), 2);
  assert.equal(getChallengeCountForRounds(5), 2);
  assert.equal(getChallengeCountForRounds(6), 3);
  assert.equal(getChallengeCountForRounds(7), 3);
  assert.equal(getChallengeCountForRounds(8), 4);
  assert.equal(getChallengeCountForRounds(10), 5);

  assert.deepEqual(generateChallengeSchedule(1), []);
  assert.deepEqual(generateChallengeSchedule(2), [1]);
  assert.deepEqual(generateChallengeSchedule(3), [1]);
  assert.deepEqual(generateChallengeSchedule(4), [1, 3]);
  assert.deepEqual(generateChallengeSchedule(5), [1, 3]);
  assert.deepEqual(generateChallengeSchedule(6), [1, 3, 5]);
  assert.deepEqual(generateChallengeSchedule(7), [1, 3, 5]);
  assert.deepEqual(generateChallengeSchedule(8), [1, 3, 5, 7]);
  assert.deepEqual(generateChallengeSchedule(10), [1, 3, 5, 7, 9]);

  for (const totalRounds of [2, 3, 4, 5, 6, 7, 8, 10]) {
    const schedule = generateChallengeSchedule(totalRounds);
    assert.equal(schedule.length, getChallengeCountForRounds(totalRounds));
    for (let i = 0; i < schedule.length; i++) {
      assert.equal(schedule[i] % 2, 1, `Expected odd round number for ${totalRounds} rounds`);
      assert.ok(schedule[i] >= 1 && schedule[i] < totalRounds);
      if (i > 0) {
        assert.equal(schedule[i] - schedule[i - 1], 2, 'Challenges must alternate (skip one round between)');
      }
    }
  }
});

test('Question picker avoids repeating IDs and maximizes type/category variety', () => {
  const used: string[] = [];
  const recentTypes: Array<'open_letter' | 'multiple_choice' | 'direct_answer' | 'recall_example'> = [];
  const recentCategories: Array<'geography' | 'science' | 'islamic'> = [];

  for (let i = 0; i < 12; i++) {
    const picked = pickNextChallengeQuestion({
      usedQuestionIds: used,
      recentTypes,
      recentCategories,
    });
    assert.ok(picked);
    assert.equal(used.includes(picked.id), false);
    if (recentTypes.length > 0) {
      assert.notEqual(picked.type, recentTypes[recentTypes.length - 1]);
    }
    if (recentCategories.length > 0) {
      assert.notEqual(picked.category, recentCategories[recentCategories.length - 1]);
    }
    used.push(picked.id);
    recentTypes.push(picked.type);
    recentCategories.push(picked.category);
  }
});

test('evaluateChallengeAnswerHint detects exact, close, and mismatch leniently', () => {
  const q = QUESTION_BANK.find((x) => x.id === 'geo_056')!; // أنقرة
  assert.equal(evaluateChallengeAnswerHint(q, 'أنقرة'), 'exact');
  assert.equal(evaluateChallengeAnswerHint(q, 'انقره'), 'exact');
  assert.equal(evaluateChallengeAnswerHint(q, 'إسطنبول'), 'mismatch');

  const q2 = QUESTION_BANK.find((x) => x.id === 'isl_056')!; // 114
  assert.equal(evaluateChallengeAnswerHint(q2, '١١٤'), 'exact');
  assert.equal(evaluateChallengeAnswerHint(q2, '114 سورة'), 'exact');
  assert.equal(evaluateChallengeAnswerHint(q2, '200'), 'mismatch');
});

test('Challenge engine orders close submissions, transfers priority on rejection, and prevents double scoring', () => {
  const state = createInitialChallengeMatchState(4);
  const active = triggerSurpriseChallengeInPlace({
    challengeState: state,
    afterRoundNumber: 1,
    nowMs: 1000,
  });
  assert.ok(active);

  const players = [
    { id: 'p1', name: 'حازم', avatarId: 'bus_captain' as const, isHost: true, isOnline: true, isReady: true, totalScore: 10, joinedAt: 1, lastSeenAt: 1 },
    { id: 'p2', name: 'سارة', avatarId: 'jasmine' as const, isHost: false, isOnline: true, isReady: true, totalScore: 10, joinedAt: 2, lastSeenAt: 2 },
    { id: 'p3', name: 'عمر', avatarId: 'falcon' as const, isHost: false, isOnline: true, isReady: true, totalScore: 10, joinedAt: 3, lastSeenAt: 3 },
  ];

  // p2 arrives first (1050ms), p3 second (1060ms), p1 third (1070ms)
  assert.equal(applyChallengeSubmission({ active, player: players[2], rawAnswer: 'إجابة صحيحة', nowMs: 1070 }).ok, true);
  assert.equal(applyChallengeSubmission({ active, player: players[1], rawAnswer: 'إجابة خاطئة', nowMs: 1050 }).ok, true);
  assert.equal(applyChallengeSubmission({ active, player: players[0], rawAnswer: 'إجابة متأخرة', nowMs: 1060 }).ok, true);

  assert.equal(active.submissions[0].playerId, 'p2');
  assert.equal(active.submissions[0].order, 1);
  assert.equal(active.submissions[1].playerId, 'p1');
  assert.equal(active.submissions[1].order, 2);
  assert.equal(active.submissions[2].playerId, 'p3');
  assert.equal(active.submissions[2].order, 3);

  // Duplicate submission rejected
  assert.equal(applyChallengeSubmission({ active, player: players[1], rawAnswer: 'تعديل', nowMs: 1080 }).ok, false);

  // Non-host decision rejected
  assert.equal(
    applyHostChallengeDecision({
      challengeState: state,
      players,
      hostId: 'p1',
      actorId: 'p2',
      targetPlayerId: 'p2',
      approve: true,
    }).ok,
    false,
  );

  // Host rejects fastest (p2) -> next pending becomes p1
  assert.equal(
    applyHostChallengeDecision({
      challengeState: state,
      players,
      hostId: 'p1',
      actorId: 'p1',
      targetPlayerId: 'p2',
      approve: false,
      nowMs: 2000,
    }).ok,
    true,
  );
  assert.equal(getNextPendingSubmission(active)?.playerId, 'p1');

  // Host approves p1 -> +20 awarded ONCE
  assert.equal(
    applyHostChallengeDecision({
      challengeState: state,
      players,
      hostId: 'p1',
      actorId: 'p1',
      targetPlayerId: 'p1',
      approve: true,
      nowMs: 2100,
    }).ok,
    true,
  );
  assert.equal(players[0].totalScore, 10 + CHALLENGE_POINTS);

  // Second approval attempt MUST fail and never add extra points
  const doubleAttempt = applyHostChallengeDecision({
    challengeState: state,
    players,
    hostId: 'p1',
    actorId: 'p1',
    targetPlayerId: 'p3',
    approve: true,
    nowMs: 2200,
  });
  assert.equal(doubleAttempt.ok, false);
  assert.equal(players[2].totalScore, 10);
  assert.equal(players[0].totalScore, 30);
  assert.equal(state.history.length, 1);

  // Close without winner test on a second challenge
  state.activeChallenge = null;
  const second = triggerSurpriseChallengeInPlace({
    challengeState: state,
    afterRoundNumber: 2,
    nowMs: 3000,
  });
  assert.ok(second);
  assert.notEqual(second.question.id, active.question.id);
  assert.equal(
    closeChallengeWithoutWinner({ challengeState: state, hostId: 'p1', actorId: 'p1', nowMs: 3500 }).ok,
    true,
  );
  assert.equal(state.history.length, 2);
  assert.equal(state.history[1].pointsAwarded, 0);
  assert.equal(state.history[1].resolutionReason, 'no_correct_answer');
  assert.equal(shouldTriggerChallengeAfterRound(state, 2, 4), false);
});

test('RoomManager runs full 3, 4, 5, 6, and 8-round matches with alternating challenges (R1 yes, R2 no, R3 yes, ...), sync, and zero question repeats', () => {
  const testCases = [
    { totalRounds: 3, expectedAfterRounds: [1] },
    { totalRounds: 4, expectedAfterRounds: [1, 3] },
    { totalRounds: 5, expectedAfterRounds: [1, 3] },
    { totalRounds: 6, expectedAfterRounds: [1, 3, 5] },
    { totalRounds: 8, expectedAfterRounds: [1, 3, 5, 7] },
  ];

  for (const tc of testCases) {
    const manager = new RoomManager();
    const created = manager.createRoom({
      playerName: 'حازم',
      avatarId: 'bus_captain',
      totalRounds: tc.totalRounds,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const joined = manager.joinRoom({
      code: created.room.code,
      playerName: 'سارة',
      avatarId: 'jasmine',
    });
    assert.equal(joined.ok, true);
    if (!joined.ok) return;

    const hostSock = createMockSocket();
    const guestSock = createMockSocket();
    manager.subscribeSocket(hostSock.ws, created.room.code, created.playerId, created.sessionToken);
    manager.subscribeSocket(guestSock.ws, created.room.code, joined.playerId, joined.sessionToken);

    const seenQuestionIds = new Set<string>();
    const triggeredAfterRounds: number[] = [];

    for (let r = 1; r <= tc.totalRounds; r++) {
      manager.handleStartRound(hostSock.ws);
      const cat0 = created.room.settings.categories[0].id;
      manager.handleAutobusComplete(hostSock.ws, { [cat0]: 'أحمد' });
      manager.handleCastVote(hostSock.ws, makeAnswerKey(created.playerId, cat0), true);
      manager.handleFinalizeVoting(hostSock.ws);

      const snapshot = manager.reconnectPlayer({
        code: created.room.code,
        playerId: created.playerId,
        sessionToken: created.sessionToken,
      });
      assert.equal(snapshot.ok, true);
      if (!snapshot.ok) return;

      const active = snapshot.room.challengeState?.activeChallenge;
      if (active) {
        triggeredAfterRounds.push(r);
        assert.equal(seenQuestionIds.has(active.question.id), false);
        seenQuestionIds.add(active.question.id);

        // Host cannot skip unresolved challenge by starting next round
        hostSock.sent.length = 0;
        manager.handleStartRound(hostSock.ws);
        assert.ok(
          hostSock.sent.some((m) => m && typeof m === 'object' && (m as { code?: string }).code === 'CHALLENGE_ACTIVE'),
        );

        const beforeScore: number =
          snapshot.room.players.find((p: { id: string; totalScore: number }) => p.id === joined.playerId)?.totalScore ?? 0;

        // Guest submits answer, Host approves -> both sockets receive +20 synced score
        manager.handleSubmitChallengeAnswer(guestSock.ws, active.question.correctAnswer);
        guestSock.sent.length = 0;
        manager.handleReviewChallengeSubmission(hostSock.ws, joined.playerId, true);

        const afterApproveGuestMsg = guestSock.sent
          .filter((m): m is { type: string; room: PublicRoomState } =>
            Boolean(m && typeof m === 'object' && (m as { type?: string }).type === 'room:state'),
          )
          .pop();
        assert.ok(afterApproveGuestMsg);
        const afterScore: number =
          afterApproveGuestMsg.room.players.find((p: { id: string; totalScore: number }) => p.id === joined.playerId)?.totalScore ?? 0;
        assert.equal(afterScore, beforeScore + 20);

        manager.handleDismissChallenge(hostSock.ws);
      }
    }

    assert.deepEqual(triggeredAfterRounds, tc.expectedAfterRounds, `Expected alternating challenges ${JSON.stringify(tc.expectedAfterRounds)} for ${tc.totalRounds} rounds`);
  }
});

test('ensureChallengeStateForMatch enforces alternating schedule (1, 3, 5, ...) even on legacy rooms and preserves triggered history', () => {
  // Legacy 3-round room with NO challengeState -> schedule is strictly [1] (Round 1 yes, Round 2 no)
  const r3 = ensureChallengeStateForMatch(undefined, 3, 1);
  assert.deepEqual(r3.scheduledAfterRounds, [1]);
  assert.equal(shouldTriggerChallengeAfterRound(r3, 1, 3), true);
  assert.equal(shouldTriggerChallengeAfterRound(r3, 2, 3), false);

  // Legacy 5-round room with old random schedule [1, 2] -> aligned strictly to [1, 3]
  const legacy5 = ensureChallengeStateForMatch(
    {
      totalChallenges: 2,
      scheduledAfterRounds: [1, 2],
      triggeredAfterRounds: [],
      usedQuestionIds: [],
      recentTypes: [],
      recentCategories: [],
      history: [],
    },
    5,
    3,
  );
  assert.deepEqual(legacy5.scheduledAfterRounds, [1, 3]);
  assert.equal(shouldTriggerChallengeAfterRound(legacy5, 2, 5), false);
  assert.equal(shouldTriggerChallengeAfterRound(legacy5, 3, 5), true);
  assert.equal(shouldTriggerChallengeAfterRound(legacy5, 4, 5), false);

  // Partial JSON state with activeChallenge undefined (missing property) MUST still trigger on odd round
  const partialState = JSON.parse(
    JSON.stringify({
      totalChallenges: 1,
      scheduledAfterRounds: [1],
      triggeredAfterRounds: [],
      usedQuestionIds: [],
      recentTypes: [],
      recentCategories: [],
      history: [],
    }),
  );
  assert.equal(shouldTriggerChallengeAfterRound(partialState, 1, 3), true);
  const triggered = triggerSurpriseChallengeInPlace({
    challengeState: partialState,
    afterRoundNumber: 1,
    nowMs: 5000,
  });
  assert.ok(triggered);
  assert.equal(triggered.afterRoundNumber, 1);

  // Already-triggered odd round never repeats and even round stays skipped
  const afterTriggered = ensureChallengeStateForMatch(
    {
      totalChallenges: 2,
      scheduledAfterRounds: [1, 3],
      triggeredAfterRounds: [1],
      usedQuestionIds: ['geo_001'],
      recentTypes: ['direct_answer'],
      recentCategories: ['geography'],
      activeChallenge: null,
      history: [],
    },
    4,
    2,
  );
  assert.deepEqual(afterTriggered.scheduledAfterRounds, [1, 3]);
  assert.equal(shouldTriggerChallengeAfterRound(afterTriggered, 1, 4), false);
  assert.equal(shouldTriggerChallengeAfterRound(afterTriggered, 2, 4), false);
  assert.equal(shouldTriggerChallengeAfterRound(afterTriggered, 3, 4), true);
});


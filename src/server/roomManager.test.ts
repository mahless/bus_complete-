import test from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { makeAnswerKey } from '../engine/voting.ts';
import { RoomManager } from './roomManager.ts';

function createMockSocket(): { ws: WebSocket; sent: unknown[] } {
  const sent: unknown[] = [];
  const ws = {
    OPEN: 1,
    readyState: 1, // WebSocket.OPEN
    send(payload: string) {
      sent.push(JSON.parse(payload));
    },
    close() {
      // no-op
    },
  } as unknown as WebSocket;
  return { ws, sent };
}

test('RoomManager accepts late-arriving guest answers within post-lock grace window and broadcasts to Host', () => {
  const manager = new RoomManager();
  const created = manager.createRoom({
    playerName: 'المضيف',
    avatarId: 'bus_captain',
    totalRounds: 1,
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

  manager.handleStartRound(hostSock.ws);

  const boyCatId = created.room.settings.categories[0].id;
  const girlCatId = created.room.settings.categories[1].id;

  // Host immediately locks round BEFORE guest's debounced answer sync reaches server
  manager.handleAutobusComplete(hostSock.ws, {
    [boyCatId]: 'أحمد',
  });

  hostSock.sent.length = 0;

  // Guest's final typed answers arrive AFTER lock (within the 6s grace window)
  manager.handleSyncAnswers(guestSock.ws, {
    [boyCatId]: 'أمير',
    [girlCatId]: 'أمل',
  });

  // Host should receive updated room:state containing Guest's answers!
  const latestStateMsg = hostSock.sent
    .filter((m): m is { type: string; room: typeof created.room } =>
      Boolean(m && typeof m === 'object' && (m as { type?: string }).type === 'room:state'),
    )
    .pop();

  assert.ok(latestStateMsg, 'Host should receive updated room:state after late guest sync');
  const round = latestStateMsg.room.currentRound;
  assert.ok(round);
  assert.equal(round.answers[makeAnswerKey(joined.playerId, boyCatId)]?.rawText, 'أمير');
  assert.equal(round.answers[makeAnswerKey(joined.playerId, girlCatId)]?.rawText, 'أمل');

  // Once Host casts a vote on Guest's answer, another late sync cannot overwrite that voted answer
  const guestBoyKey = makeAnswerKey(joined.playerId, boyCatId);
  manager.handleCastVote(hostSock.ws, guestBoyKey, true);
  manager.handleSyncAnswers(guestSock.ws, {
    [boyCatId]: 'محاولة تعديل',
  });

  const afterVoteState = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(afterVoteState.ok, true);
  if (afterVoteState.ok) {
    assert.equal(afterVoteState.room.currentRound?.answers[guestBoyKey]?.rawText, 'أمير');
  }
});

test('RoomManager enforces fixed 120s duration (+4s letter draw buffer), bulk host approval, and host claim recovery', () => {
  const manager = new RoomManager();
  const created = manager.createRoom({
    playerName: 'المضيف',
    avatarId: 'bus_captain',
    totalRounds: 2,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.room.settings.roundDurationSec, 120);

  const joined = manager.joinRoom({
    code: created.room.code,
    playerName: 'كريم',
    avatarId: 'falcon',
  });
  assert.equal(joined.ok, true);
  if (!joined.ok) return;

  const hostSock = createMockSocket();
  const guestSock = createMockSocket();
  manager.subscribeSocket(hostSock.ws, created.room.code, created.playerId, created.sessionToken);
  manager.subscribeSocket(guestSock.ws, created.room.code, joined.playerId, joined.sessionToken);

  // Start round and check 120s + 4s letter draw buffer
  manager.handleStartRound(hostSock.ws);
  const startedState = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(startedState.ok, true);
  if (!startedState.ok || !startedState.room.currentRound) return;

  const round = startedState.room.currentRound;
  assert.equal(round.durationSec, 120);
  assert.equal(round.endsAt - round.startedAt, 124_000);

  const cat0 = created.room.settings.categories[0].id;
  const cat1 = created.room.settings.categories[1].id;
  const letter = round.letter;

  // Both players submit answers starting with round letter
  manager.handleSyncAnswers(guestSock.ws, {
    [cat0]: `${letter}حمد`,
    [cat1]: `${letter}سماء`,
  });
  manager.handleAutobusComplete(hostSock.ws, {
    [cat0]: `${letter}دهم`,
    [cat1]: `${letter}مل`,
  });

  const kHost0 = makeAnswerKey(created.playerId, cat0);
  const kHost1 = makeAnswerKey(created.playerId, cat1);
  const kGuest0 = makeAnswerKey(joined.playerId, cat0);
  const kGuest1 = makeAnswerKey(joined.playerId, cat1);

  // Guest cannot cast bulk votes
  guestSock.sent.length = 0;
  manager.handleCastBulkVotes(guestSock.ws, { [kHost0]: true, [kGuest0]: true });
  const rejectedMsg = guestSock.sent.find(
    (m) => m && typeof m === 'object' && (m as { type?: string }).type === 'error',
  );
  assert.ok(rejectedMsg, 'Non-host bulk vote must be rejected');

  // Host approves all 4 answers in 1 single bulk call
  manager.handleCastBulkVotes(hostSock.ws, {
    [kHost0]: true,
    [kHost1]: true,
    [kGuest0]: true,
    [kGuest1]: true,
  });

  const afterBulk = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(afterBulk.ok, true);
  if (afterBulk.ok && afterBulk.room.currentRound) {
    for (const k of [kHost0, kHost1, kGuest0, kGuest1]) {
      assert.equal(afterBulk.room.currentRound.votes[k]?.[created.playerId], true);
    }
  }

  // Guest cannot claim host while host is online & active
  guestSock.sent.length = 0;
  manager.handleClaimHost(guestSock.ws);
  const claimBlocked = guestSock.sent.find(
    (m) => m && typeof m === 'object' && (m as { code?: string }).code === 'HOST_STILL_ACTIVE',
  );
  assert.ok(claimBlocked, 'Active host must not be hijacked');

  // Host disconnects -> Guest can now claim host cleanly
  manager.handleDisconnect(hostSock.ws);
  manager.handleClaimHost(guestSock.ws);

  const afterClaim = manager.reconnectPlayer({
    code: created.room.code,
    playerId: joined.playerId,
    sessionToken: joined.sessionToken,
  });
  assert.equal(afterClaim.ok, true);
  if (afterClaim.ok) {
    assert.equal(afterClaim.room.hostId, joined.playerId);
  }
});

test('RoomManager restricts manual duplicate marking to host and keeps reject/duplicate states consistent', () => {
  const manager = new RoomManager();
  const created = manager.createRoom({
    playerName: 'حازم',
    avatarId: 'bus_captain',
    totalRounds: 1,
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

  manager.handleStartRound(hostSock.ws);
  const cat0 = created.room.settings.categories[0].id;
  const kHost0 = makeAnswerKey(created.playerId, cat0);
  const kGuest0 = makeAnswerKey(joined.playerId, cat0);

  manager.handleAutobusComplete(hostSock.ws, { [cat0]: 'أحمد' });
  manager.handleSyncAnswers(guestSock.ws, { [cat0]: 'أحمدد' });

  // Non-host guest cannot mark duplicates
  guestSock.sent.length = 0;
  manager.handleSetDuplicate(guestSock.ws, kHost0, true);
  assert.ok(
    guestSock.sent.some((m) => m && typeof m === 'object' && (m as { type?: string }).type === 'error'),
    'Non-host duplicate toggle must be rejected',
  );

  // Host rejects guest answer first, then marks it duplicate -> auto-approves it as duplicate (5 pts)
  manager.handleCastVote(hostSock.ws, kGuest0, false);
  manager.handleSetDuplicate(hostSock.ws, kGuest0, true);

  let state = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(state.ok, true);
  if (state.ok && state.room.currentRound) {
    assert.equal(state.room.currentRound.manualDuplicates?.[kGuest0], true);
    assert.equal(state.room.currentRound.votes[kGuest0]?.[created.playerId], true);
  }

  // Host marks host answer duplicate too, then rejects it -> manual duplicate flag clears cleanly
  manager.handleSetDuplicate(hostSock.ws, kHost0, true);
  manager.handleCastVote(hostSock.ws, kHost0, false);

  state = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(state.ok, true);
  if (state.ok && state.room.currentRound) {
    assert.equal(state.room.currentRound.manualDuplicates?.[kHost0], undefined);
    assert.equal(state.room.currentRound.votes[kHost0]?.[created.playerId], false);
  }

  // Finalize and confirm guest received 5 duplicate pts, host received 0 rejected pts
  manager.handleFinalizeVoting(hostSock.ws);
  state = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(state.ok, true);
  if (state.ok && state.room.currentRound?.scoreResult) {
    assert.equal(state.room.currentRound.scoreResult.evaluatedAnswers[kGuest0].points, 5);
    assert.equal(state.room.currentRound.scoreResult.evaluatedAnswers[kGuest0].isDuplicate, true);
    assert.equal(state.room.currentRound.scoreResult.evaluatedAnswers[kHost0].points, 0);
  }
});

test('RoomManager respects initialUsedLetters and preserves unseen letter deck across playAgain', () => {
  const manager = new RoomManager();
  // Provide 25 of 26 playable letters so only 'ي' remains unseen in this cycle
  const first25 = [
    'أ', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ر', 'ز', 'س', 'ش', 'ص',
    'ض', 'ط', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و',
  ];
  const created = manager.createRoom({
    playerName: 'حازم',
    avatarId: 'bus_captain',
    totalRounds: 1,
    initialUsedLetters: [...first25, 'أ', 'INVALID'],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const hostSock = createMockSocket();
  manager.subscribeSocket(hostSock.ws, created.room.code, created.playerId, created.sessionToken);

  manager.handleStartRound(hostSock.ws);
  const round1 = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(round1.ok, true);
  if (!round1.ok || !round1.room.currentRound) return;
  assert.equal(round1.room.currentRound.letter, 'ي');

  // Lock and finalize round 1, then playAgain
  const cat0 = created.room.settings.categories[0].id;
  manager.handleAutobusComplete(hostSock.ws, { [cat0]: 'ياسر' });
  manager.handleFinalizeVoting(hostSock.ws);
  manager.handlePlayAgain(hostSock.ws);

  const afterReset = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(afterReset.ok, true);
  if (!afterReset.ok) return;
  // Deck was exhausted after 26 letters -> retains last played letter 'ي' so next round cannot repeat it
  assert.deepEqual(afterReset.room.usedLetters, ['ي']);

  manager.handleStartRound(hostSock.ws);
  const round2 = manager.reconnectPlayer({
    code: created.room.code,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(round2.ok, true);
  if (!round2.ok || !round2.room.currentRound) return;
  assert.notEqual(round2.room.currentRound.letter, 'ي');
});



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

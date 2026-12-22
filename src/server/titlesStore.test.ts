import test from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { makeAnswerKey } from '../engine/voting.ts';
import { RoomManager } from './roomManager.ts';
import { TitlesStore } from './titlesStore.ts';

function createMockSocket(): { ws: WebSocket; sent: Array<{ type: string; [key: string]: unknown }> } {
  const sent: Array<{ type: string; [key: string]: unknown }> = [];
  const ws = {
    OPEN: 1,
    readyState: 1,
    send(payload: string) {
      sent.push(JSON.parse(payload));
    },
    close() {},
  } as unknown as WebSocket;
  return { ws, sent };
}

test('RoomManager + TitlesStore end-to-end: 3-player match, bronze unlock, announcement, equip, and no double counting', () => {
  const titlesStore = new TitlesStore({ persistEnabled: false });
  const manager = new RoomManager({ titlesStore });

  // Create room with 3 verified players (only 2 categories, 1 round for fast clean match simulation)
  const p1 = manager.createRoom({
    playerName: 'أحمد',
    avatarId: 'bus_captain',
    totalRounds: 1,
    verifiedUid: 'uid_ahmed',
  });
  assert.equal(p1.ok, true);
  if (!p1.ok) return;

  const p2 = manager.joinRoom({
    code: p1.room.code,
    playerName: 'سارة',
    avatarId: 'jasmine',
    verifiedUid: 'uid_sara',
  });
  const p3 = manager.joinRoom({
    code: p1.room.code,
    playerName: 'كريم',
    avatarId: 'falcon',
    verifiedUid: 'uid_kareem',
  });
  assert.equal(p2.ok, true);
  assert.equal(p3.ok, true);
  if (!p2.ok || !p3.ok) return;

  const s1 = createMockSocket();
  const s2 = createMockSocket();
  const s3 = createMockSocket();
  manager.subscribeSocket(s1.ws, p1.room.code, p1.playerId, p1.sessionToken);
  manager.subscribeSocket(s2.ws, p1.room.code, p2.playerId, p2.sessionToken);
  manager.subscribeSocket(s3.ws, p1.room.code, p3.playerId, p3.sessionToken);

  const cats = p1.room.settings.categories;

  // Locked title cannot be equipped
  const equipEarly = titlesStore.equipTitle('uid_ahmed', 'fast');
  assert.equal(equipEarly.ok, false);
  if (!equipEarly.ok) {
    assert.equal(equipEarly.status, 403);
  }

  // Play 5 completed 1-round matches where:
  // - أحمد wins with 100% unique + presses autobus complete -> qualifies for fast + knowledge
  // - كريم fills ALL slots with wrong answers (0 empty, 100% wrong) -> qualifies for bluffer
  for (let matchIdx = 1; matchIdx <= 5; matchIdx++) {
    s1.sent.length = 0;
    s2.sent.length = 0;
    s3.sent.length = 0;

    manager.handleStartRound(s1.ws);
    const snap = manager.reconnectPlayer({
      code: p1.room.code,
      playerId: p1.playerId,
      sessionToken: p1.sessionToken,
    });
    assert.equal(snap.ok, true);
    if (!snap.ok || !snap.room.currentRound) return;
    const letter = snap.room.currentRound.letter;

    const p1Ans: Record<string, string> = {};
    const p2Ans: Record<string, string> = {};
    const p3Ans: Record<string, string> = {};
    cats.forEach((cat, i) => {
      p1Ans[cat.id] = `${letter}حمد${i}`;
      p2Ans[cat.id] = `${letter}سارة${i}`;
      p3Ans[cat.id] = `خطأ${i}`;
    });

    manager.handleSyncAnswers(s2.ws, p2Ans);
    manager.handleSyncAnswers(s3.ws, p3Ans);
    manager.handleAutobusComplete(s1.ws, p1Ans);

    // Host approves p1 (unique winner) and p2 (all duplicate/second place, 100% wrong=0) and rejects p3 (100% wrong, 0 empty)
    const votes: Record<string, boolean> = {};
    for (const cat of cats) {
      votes[makeAnswerKey(p1.playerId, cat.id)] = true;
      votes[makeAnswerKey(p2.playerId, cat.id)] = true;
      votes[makeAnswerKey(p3.playerId, cat.id)] = false;
    }
    // Mark p2 answers as manual duplicates so p1 strictly wins (10 pts vs 5 pts each) and p2 gets 0 titles
    manager.handleCastBulkVotes(s1.ws, votes);
    for (const cat of cats) {
      manager.handleSetDuplicate(s1.ws, makeAnswerKey(p2.playerId, cat.id), true);
    }
    manager.handleFinalizeVoting(s1.ws);

    // Calling finalize twice must NEVER double count
    manager.handleFinalizeVoting(s1.ws);

    if (matchIdx === 5) {
      const announcements = s2.sent.filter((m) => m.type === 'title:unlocked');
      assert.equal(announcements.length, 3, 'Should broadcast fast, knowledge, and bluffer bronze unlocks');
      const messages = announcements.map((m) => (m.announcement as { message: string }).message);
      assert.ok(messages.includes('أحمد حصل على لقب السريع البرونزي'));
      assert.ok(messages.includes('أحمد حصل على لقب خبير المعلومات البرونزي'));
      assert.ok(messages.includes('كريم حصل على لقب الهبيد البرونزي'));
    }

    if (matchIdx < 5) {
      manager.handlePlayAgain(s1.ws);
    }
  }

  // Verify authoritative server owner payloads
  const ahmed = titlesStore.getOwnerPayload('uid_ahmed');
  assert.equal(ahmed.summary.highestTier, 'bronze');
  assert.equal(ahmed.summary.totalUnlockedTiers, 2);
  assert.equal(ahmed.unseenUnlocks.length, 2);

  // Acknowledge one unlock and confirm it doesn't reappear
  titlesStore.acknowledgeUnlocks('uid_ahmed', [ahmed.unseenUnlocks[0].eventId]);
  assert.equal(titlesStore.getOwnerPayload('uid_ahmed').unseenUnlocks.length, 1);

  // Equip unlocked title and refresh live room badge
  const eq = titlesStore.equipTitle('uid_ahmed', 'fast');
  assert.equal(eq.ok, true);
  manager.refreshTitleBadgeForUid('uid_ahmed');

  const publicAfterEquip = manager.getPlayerPublicTitles(p1.room.code, p1.playerId);
  assert.equal(publicAfterEquip?.equippedTitleName, 'السريع');
  assert.equal(publicAfterEquip?.highestTier, 'bronze');

  const kareem = titlesStore.getOwnerPayload('uid_kareem');
  assert.equal(kareem.summary.entries.find((e) => e.titleId === 'bluffer')?.tier, 'bronze');
  assert.equal(kareem.summary.entries.find((e) => e.titleId === 'fast')?.tier, 'none');

  // Sara finished 2nd with all duplicate approved answers (no win, no wrong) -> 0 titles
  const sara = titlesStore.getOwnerPayload('uid_sara');
  assert.equal(sara.summary.highestTier, 'none');
  assert.equal(sara.summary.totalUnlockedTiers, 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import type { PublicRoomState } from '../engine/types.ts';
import { makeAnswerKey } from '../engine/voting.ts';
import {
  acknowledgeLocalTitleUnlocks,
  buildPublicTitleSummaryFromBadge,
  equipLocalTitle,
  fetchMyLocalTitles,
  LOCAL_TITLES_STORAGE_KEY,
  recordCompletedMatchLocally,
} from './titlesLocal.ts';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return mock;
}

function makeRoom(params: {
  code: string;
  matchNumber?: number;
  createdAt?: number;
  playerCount?: number;
  allWrongNoEmpty?: boolean;
}): PublicRoomState {
  const playerCount = params.playerCount ?? 3;
  const players = Array.from({ length: playerCount }, (_, i) => ({
    id: `p${i + 1}`,
    name: `لاعب ${i + 1}`,
    avatarId: 'bus_captain' as const,
    isHost: i === 0,
    isOnline: true,
    isReady: true,
    totalScore: i === 0 ? 50 : 20,
    joinedAt: 1000,
    lastSeenAt: 1000,
  }));

  const categories = [
    { id: 'c1', label: 'ولد', isDefault: true },
    { id: 'c2', label: 'بنت', isDefault: true },
    { id: 'c3', label: 'حيوان', isDefault: true },
    { id: 'c4', label: 'نبات', isDefault: true },
    { id: 'c5', label: 'بلاد', isDefault: true },
  ];

  const evaluatedAnswers: Record<string, any> = {};
  for (const cat of categories) {
    const key = makeAnswerKey('p1', cat.id);
    evaluatedAnswers[key] = params.allWrongNoEmpty
      ? {
          answerKey: key,
          playerId: 'p1',
          categoryId: cat.id,
          rawText: 'خطأ',
          normalizedText: 'خطا',
          isEmpty: false,
          startsWithLetter: true,
          yesCount: 0,
          noCount: 1,
          eligibleCount: 1,
          isApproved: false,
          isDuplicate: false,
          points: 0,
          decidedBy: 'host',
        }
      : {
          answerKey: key,
          playerId: 'p1',
          categoryId: cat.id,
          rawText: 'صح',
          normalizedText: 'صح',
          isEmpty: false,
          startsWithLetter: true,
          yesCount: 1,
          noCount: 0,
          eligibleCount: 1,
          isApproved: true,
          isDuplicate: false,
          points: 10,
          decidedBy: 'host',
        };
  }

  return {
    code: params.code,
    phase: 'finished',
    hostId: 'p1',
    createdAt: params.createdAt ?? 1700000000000,
    updatedAt: 1700000005000,
    serverNow: 1700000005000,
    matchNumber: params.matchNumber ?? 1,
    usedLetters: ['أ'],
    settings: {
      totalRounds: 1,
      roundDurationSec: 120,
      categories,
      scoringRules: {
        uniqueValidPoints: 10,
        duplicateValidPoints: 5,
        rejectedOrEmptyPoints: 0,
        tieAcceptsAnswer: true,
      },
    },
    players,
    currentRound: null,
    completedRounds: [
      {
        roundNumber: 1,
        letter: 'أ',
        scoredAt: 1700000004000,
        endedByPlayerId: 'p1',
        endReason: 'autobus_complete',
        evaluatedAnswers,
        playerSummaries: players.map((p) => ({
          playerId: p.id,
          playerName: p.name,
          avatarId: p.avatarId,
          roundPoints: p.totalScore,
          cumulativePoints: p.totalScore,
          uniqueCount: p.id === 'p1' && !params.allWrongNoEmpty ? 5 : 0,
          duplicateCount: 0,
          rejectedOrEmptyCount: p.id === 'p1' && params.allWrongNoEmpty ? 5 : 0,
        })),
      },
    ],
  };
}

test('Local titles: records eligible 3-player matches, prevents duplicates, unlocks bronze at 5, equips, and acknowledges modal', () => {
  const storage = installMemoryLocalStorage();

  // Ineligible 2-player match records clear feedback without counting
  const tooSmall = recordCompletedMatchLocally({
    room: makeRoom({ code: 'TWO2', playerCount: 2 }),
    playerId: 'p1',
    playerName: 'أحمد',
  });
  assert.equal(tooSmall.eligible, false);
  assert.equal(tooSmall.feedback.reason, 'too_few_players');
  assert.equal(fetchMyLocalTitles().summary.entries.find((e) => e.titleId === 'fast')?.qualifyingCount, 0);

  // Play 4 qualifying matches (win + autobus + 100% unique => both fast & knowledge)
  for (let i = 1; i <= 4; i++) {
    const res = recordCompletedMatchLocally({
      room: makeRoom({ code: `RM${i}A`, matchNumber: i }),
      playerId: 'p1',
      playerName: 'أحمد',
    });
    assert.equal(res.eligible, true);
    assert.equal(res.unlocked.length, 0);
  }

  // Re-recording match 4 must be a duplicate no-op
  const dup = recordCompletedMatchLocally({
    room: makeRoom({ code: 'RM4A', matchNumber: 4 }),
    playerId: 'p1',
    playerName: 'أحمد',
  });
  assert.equal(dup.wasDuplicate, true);
  assert.equal(fetchMyLocalTitles().summary.entries.find((e) => e.titleId === 'fast')?.qualifyingCount, 4);

  // 5th match unlocks bronze for both fast and knowledge
  const fifth = recordCompletedMatchLocally({
    room: makeRoom({ code: 'RM5A', matchNumber: 5 }),
    playerId: 'p1',
    playerName: 'أحمد',
  });
  assert.equal(fifth.unlocked.length, 2);
  assert.equal(fifth.badge.highestTier, 'bronze');
  assert.ok(storage.getItem(LOCAL_TITLES_STORAGE_KEY));

  // Unseen unlocks persist until acknowledged
  assert.equal(fetchMyLocalTitles().unseenUnlocks.length, 2);
  acknowledgeLocalTitleUnlocks([fifth.unlocked[0].eventId]);
  assert.equal(fetchMyLocalTitles().unseenUnlocks.length, 1);

  // Equip unlocked title succeeds; equipping locked title fails
  const lockedAttempt = equipLocalTitle('bluffer');
  assert.equal(lockedAttempt.ok, false);
  const okEquip = equipLocalTitle('fast');
  assert.equal(okEquip.ok, true);
  if (okEquip.ok) {
    assert.equal(okEquip.badge.equippedTitleName, 'السريع');
  }

  // Public summary from teammate badge reflects tier & equipped title without fake 0/5 bars
  const peerSummary = buildPublicTitleSummaryFromBadge(
    {
      highestTier: 'gold',
      equippedTitleId: 'knowledge',
      equippedTitleName: 'خبير المعلومات',
      equippedTitleTier: 'gold',
    },
    'سارة',
  );
  assert.equal(peerSummary.highestTier, 'gold');
  assert.equal(peerSummary.equippedTitleName, 'خبير المعلومات');
  assert.equal(peerSummary.entries.length, 0);
});

test('Local titles: bluffer counts with 100% wrong and zero empty slots', () => {
  installMemoryLocalStorage();
  const res = recordCompletedMatchLocally({
    room: makeRoom({ code: 'BLF1', allWrongNoEmpty: true }),
    playerId: 'p1',
    playerName: 'أحمد',
  });
  assert.equal(res.eligible, true);
  assert.deepEqual(res.feedback.qualifiedTitleIds, ['bluffer']);
  assert.equal(fetchMyLocalTitles().summary.entries.find((e) => e.titleId === 'bluffer')?.qualifyingCount, 1);
});

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  TITLE_BY_ID,
  TITLE_IDS,
  TITLES_CONFIG,
  type TitleId,
  type TitleTier,
  type UnlockedTitleTier,
} from '../data/titlesConfig.ts';
import {
  buildPublicTitleBadge,
  buildPublicTitleSummary,
  computeHighestTier,
  createEmptyUserTitlesState,
  evaluatePlayerMatchForTitles,
  formatTitleAnnouncement,
  getTierForCount,
  isValidTitleId,
  type PublicPlayerTitleBadge,
  type PublicTitleSummary,
  type TitleUnlockRecord,
  type UserTitlesState,
} from '../engine/titles.ts';
import type { PublicRoomState, TitleUnlockAnnouncement } from '../engine/types.ts';
import { db } from './firebase.ts';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirestoreUserTitlesDoc {
  uid: string;
  fastCount: number;
  knowledgeCount: number;
  blufferCount: number;
  equippedTitleId: 'none' | TitleId;
  highestTier: TitleTier;
  processedMatchCount: number;
}

interface FirestoreProcessedMatchDoc {
  matchId: string;
  uid: string;
  roomCode: string;
  qualifiedTitles: TitleId[];
  unlockedEvents: TitleUnlockRecord[];
  seenByOwner: boolean;
}

function toSafeCount(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100000, Math.floor(val)));
}

function toUserTitlesState(uid: string, raw: Partial<FirestoreUserTitlesDoc> | undefined): UserTitlesState {
  if (!raw) return createEmptyUserTitlesState(uid);
  const counts: Record<TitleId, number> = {
    fast: toSafeCount(raw.fastCount),
    knowledge: toSafeCount(raw.knowledgeCount),
    bluffer: toSafeCount(raw.blufferCount),
  };
  const tiers: Record<TitleId, TitleTier> = {
    fast: getTierForCount(counts.fast, TITLE_BY_ID.fast),
    knowledge: getTierForCount(counts.knowledge, TITLE_BY_ID.knowledge),
    bluffer: getTierForCount(counts.bluffer, TITLE_BY_ID.bluffer),
  };
  const equippedRaw = raw.equippedTitleId;
  const equippedTitleId: TitleId | null =
    isValidTitleId(equippedRaw) && tiers[equippedRaw] !== 'none' ? equippedRaw : null;

  return {
    uid,
    counts,
    tiers,
    equippedTitleId,
    highestTier: computeHighestTier(tiers),
    processedMatchIds: [],
    unlockHistory: [],
    updatedAt: Date.now(),
  };
}

function mapFirestoreErrorToArabic(error: unknown, fallback: string): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  if (code === 'permission-denied') {
    return 'لا تملك صلاحية تنفيذ هذا الإجراء حالياً، تأكد من تسجيل الدخول ثم حاول مجددًا.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'تعذر الوصول إلى قاعدة البيانات الآن، تحقق من الإنترنت ثم حاول مجددًا.';
  }
  return fallback;
}

export function buildMatchIdForTitles(
  room: Pick<PublicRoomState, 'code' | 'createdAt' | 'matchNumber'>,
): string {
  const cleanCode = room.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'ROOM';
  const seq = Math.max(1, Math.floor(room.matchNumber ?? 1));
  const ts = Math.max(1, Math.floor(room.createdAt || Date.now()));
  return `${cleanCode}_m${seq}_${ts}`.slice(0, 128);
}

async function ensureUserTitlesDoc(uid: string): Promise<UserTitlesState> {
  if (!ID_PATTERN.test(uid)) {
    throw new Error('Invalid user ID.');
  }
  const ref = doc(db, 'userTitles', uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return toUserTitlesState(uid, snap.data() as Partial<FirestoreUserTitlesDoc>);
  }
  await setDoc(ref, {
    uid,
    fastCount: 0,
    knowledgeCount: 0,
    blufferCount: 0,
    equippedTitleId: 'none',
    highestTier: 'none',
    processedMatchCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return createEmptyUserTitlesState(uid);
}

export async function fetchMyTitlesFromFirestore(uid: string): Promise<
  | { ok: true; data: { summary: PublicTitleSummary; unseenUnlocks: TitleUnlockRecord[] } }
  | { ok: false; status: number; error: string }
> {
  try {
    const state = await ensureUserTitlesDoc(uid);
    const unseenUnlocks: TitleUnlockRecord[] = [];
    try {
      const ledgerQuery = query(
        collection(db, 'userTitles', uid, 'processedMatches'),
        where('uid', '==', uid),
      );
      const ledgerSnap = await getDocs(ledgerQuery);
      for (const docSnap of ledgerSnap.docs) {
        const data = docSnap.data() as Partial<FirestoreProcessedMatchDoc>;
        if (data.seenByOwner === false && Array.isArray(data.unlockedEvents)) {
          for (const ev of data.unlockedEvents) {
            if (ev && typeof ev.eventId === 'string' && isValidTitleId(ev.titleId)) {
              unseenUnlocks.push({ ...ev, seenByOwner: false });
            }
          }
        }
      }
      unseenUnlocks.sort((a, b) => (a.unlockedAt ?? 0) - (b.unlockedAt ?? 0));
    } catch {
      // Non-fatal: still display the user's titles summary cleanly
    }

    return {
      ok: true,
      data: {
        summary: buildPublicTitleSummary(state),
        unseenUnlocks,
      },
    };
  } catch (error) {
    return {
      ok: false,
      status: 500,
      error: mapFirestoreErrorToArabic(error, 'تعذر تحميل الألقاب من السحابة، حاول مجددًا.'),
    };
  }
}

export async function fetchPublicTitlesFromFirestore(
  targetUid: string,
  displayName?: string,
): Promise<
  | { ok: true; data: { summary: PublicTitleSummary } }
  | { ok: false; status: number; error: string }
> {
  if (!ID_PATTERN.test(targetUid)) {
    return { ok: false, status: 400, error: 'معرّف اللاعب غير صالح.' };
  }
  try {
    const ref = doc(db, 'userTitles', targetUid);
    const snap = await getDoc(ref);
    const state = snap.exists()
      ? toUserTitlesState(targetUid, snap.data() as Partial<FirestoreUserTitlesDoc>)
      : createEmptyUserTitlesState(targetUid);
    return {
      ok: true,
      data: { summary: buildPublicTitleSummary(state, displayName) },
    };
  } catch (error) {
    return {
      ok: false,
      status: 500,
      error: mapFirestoreErrorToArabic(error, 'تعذر عرض ألقاب هذا اللاعب حالياً.'),
    };
  }
}

export async function equipTitleInFirestore(
  uid: string,
  titleId: TitleId | null,
): Promise<
  | { ok: true; data: { badge: PublicPlayerTitleBadge; summary: PublicTitleSummary } }
  | { ok: false; status: number; error: string }
> {
  if (titleId !== null && !isValidTitleId(titleId)) {
    return { ok: false, status: 400, error: 'اللقب المطلوب غير صالح.' };
  }

  try {
    const current = await ensureUserTitlesDoc(uid);
    if (titleId !== null && current.tiers[titleId] === 'none') {
      return { ok: false, status: 403, error: 'لا يمكن اختيار لقب لم يتم فتحه بعد.' };
    }

    const ref = doc(db, 'userTitles', uid);
    await updateDoc(ref, {
      equippedTitleId: titleId ?? 'none',
      updatedAt: serverTimestamp(),
    });

    const nextState: UserTitlesState = {
      ...current,
      equippedTitleId: titleId,
      updatedAt: Date.now(),
    };
    return {
      ok: true,
      data: {
        badge: buildPublicTitleBadge(nextState),
        summary: buildPublicTitleSummary(nextState),
      },
    };
  } catch (error) {
    return {
      ok: false,
      status: 500,
      error: mapFirestoreErrorToArabic(error, 'تعذر حفظ اللقب المختار، حاول مجددًا.'),
    };
  }
}

export async function acknowledgeTitleUnlocksInFirestore(
  uid: string,
  eventIds: string[],
): Promise<{ ok: true; acknowledged: number } | { ok: false; error: string }> {
  const targetIds = new Set(eventIds.filter((id) => typeof id === 'string' && id.length > 0));
  if (targetIds.size === 0) return { ok: true, acknowledged: 0 };

  try {
    const ledgerQuery = query(
      collection(db, 'userTitles', uid, 'processedMatches'),
      where('uid', '==', uid),
    );
    const snap = await getDocs(ledgerQuery);
    let acknowledged = 0;

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Partial<FirestoreProcessedMatchDoc>;
      if (data.seenByOwner !== false || !Array.isArray(data.unlockedEvents)) continue;
      const matches = data.unlockedEvents.some(
        (ev) => ev && typeof ev.eventId === 'string' && targetIds.has(ev.eventId),
      );
      if (matches) {
        await updateDoc(docSnap.ref, { seenByOwner: true });
        acknowledged += 1;
      }
    }

    return { ok: true, acknowledged };
  } catch (error) {
    return {
      ok: false,
      error: mapFirestoreErrorToArabic(error, 'تعذر تأكيد الإشعار.'),
    };
  }
}

export interface RecordMatchTitlesOutcome {
  eligible: boolean;
  wasDuplicate: boolean;
  badge: PublicPlayerTitleBadge | null;
  summary: PublicTitleSummary | null;
  unlocked: TitleUnlockRecord[];
  announcements: TitleUnlockAnnouncement[];
}

/**
 * Evaluates a completed approved match using the shared pure engine and persists
 * the player's cumulative progress atomically in Firestore with per-matchId idempotency.
 */
export async function recordCompletedMatchInFirestore(params: {
  uid: string;
  room: PublicRoomState;
  playerId: string;
  playerName: string;
}): Promise<RecordMatchTitlesOutcome> {
  const { uid, room, playerId, playerName } = params;
  const evaluation = evaluatePlayerMatchForTitles(room, playerId);

  if (!evaluation.eligibleMatch) {
    return {
      eligible: false,
      wasDuplicate: false,
      badge: null,
      summary: null,
      unlocked: [],
      announcements: [],
    };
  }

  const matchId = buildMatchIdForTitles(room);
  const cleanRoomCode = room.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!ID_PATTERN.test(uid) || !ID_PATTERN.test(matchId) || cleanRoomCode.length < 4) {
    return {
      eligible: false,
      wasDuplicate: false,
      badge: null,
      summary: null,
      unlocked: [],
      announcements: [],
    };
  }

  await ensureUserTitlesDoc(uid);

  const userRef = doc(db, 'userTitles', uid);
  const matchRef = doc(db, 'userTitles', uid, 'processedMatches', matchId);
  const nowMs = Date.now();

  const txResult = await runTransaction(db, async (tx) => {
    const matchSnap = await tx.get(matchRef);
    const userSnap = await tx.get(userRef);
    const currentState = toUserTitlesState(
      uid,
      userSnap.exists() ? (userSnap.data() as Partial<FirestoreUserTitlesDoc>) : undefined,
    );
    const currentProcessedCount = userSnap.exists()
      ? toSafeCount((userSnap.data() as Partial<FirestoreUserTitlesDoc>).processedMatchCount)
      : 0;

    if (matchSnap.exists()) {
      return {
        wasDuplicate: true,
        nextState: currentState,
        unlocked: [] as TitleUnlockRecord[],
      };
    }

    const qualifiedSet = new Set<TitleId>(
      evaluation.qualifiedTitleIds.filter((id) => TITLE_IDS.includes(id)),
    );
    const nextCounts: Record<TitleId, number> = { ...currentState.counts };
    const nextTiers: Record<TitleId, TitleTier> = { ...currentState.tiers };
    const unlocked: TitleUnlockRecord[] = [];

    for (const titleId of qualifiedSet) {
      const def = TITLE_BY_ID[titleId];
      const prevTier = nextTiers[titleId] ?? 'none';
      nextCounts[titleId] = Math.min(100000, (nextCounts[titleId] ?? 0) + 1);
      const computedTier = getTierForCount(nextCounts[titleId], def);
      nextTiers[titleId] = computedTier;

      if (TITLES_CONFIG.tierRank[computedTier] > TITLES_CONFIG.tierRank[prevTier]) {
        const unlockedTier = computedTier as UnlockedTitleTier;
        unlocked.push({
          eventId: `${matchId}_${titleId}_${unlockedTier}`,
          titleId,
          titleName: def.name,
          newTier: unlockedTier,
          tierAdjective: TITLES_CONFIG.tierAdjectives[unlockedTier],
          qualifyingCount: nextCounts[titleId],
          unlockedAt: nowMs,
          seenByOwner: false,
        });
      }
    }

    const nextHighest = computeHighestTier(nextTiers);
    const nextProcessedMatchCount = Math.min(100000, currentProcessedCount + 1);

    tx.update(userRef, {
      fastCount: nextCounts.fast,
      knowledgeCount: nextCounts.knowledge,
      blufferCount: nextCounts.bluffer,
      highestTier: nextHighest,
      processedMatchCount: nextProcessedMatchCount,
      updatedAt: serverTimestamp(),
    });

    tx.set(matchRef, {
      matchId,
      uid,
      roomCode: cleanRoomCode,
      qualifiedTitles: Array.from(qualifiedSet),
      unlockedEvents: unlocked,
      seenByOwner: unlocked.length === 0,
      createdAt: serverTimestamp(),
    });

    const nextState: UserTitlesState = {
      ...currentState,
      counts: nextCounts,
      tiers: nextTiers,
      highestTier: nextHighest,
      updatedAt: nowMs,
    };

    return {
      wasDuplicate: false,
      nextState,
      unlocked,
    };
  });

  const announcements: TitleUnlockAnnouncement[] = txResult.unlocked.map((unlock) => ({
    eventId: unlock.eventId,
    playerId,
    playerName,
    titleId: unlock.titleId,
    titleName: unlock.titleName,
    newTier: unlock.newTier,
    tierAdjective: unlock.tierAdjective,
    message: formatTitleAnnouncement(playerName, unlock.titleId, unlock.newTier),
    unlockedAt: unlock.unlockedAt,
  }));

  return {
    eligible: true,
    wasDuplicate: txResult.wasDuplicate,
    badge: buildPublicTitleBadge(txResult.nextState),
    summary: buildPublicTitleSummary(txResult.nextState),
    unlocked: txResult.unlocked,
    announcements,
  };
}

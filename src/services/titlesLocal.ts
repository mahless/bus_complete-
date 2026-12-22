import {
  TITLE_BY_ID,
  TITLE_IDS,
  TITLES_CONFIG,
  type TitleId,
  type TitleTier,
  type UnlockedTitleTier,
} from '../data/titlesConfig.ts';
import {
  applyMatchQualificationToUser,
  buildPublicTitleBadge,
  buildPublicTitleSummary,
  computeHighestTier,
  createEmptyUserTitlesState,
  evaluatePlayerMatchForTitles,
  formatTitleAnnouncement,
  getTierForCount,
  isValidTitleId,
  validateAndApplyEquipTitle,
  type PublicPlayerTitleBadge,
  type PublicTitleSummary,
  type TitleUnlockRecord,
  type UserTitlesState,
} from '../engine/titles.ts';
import type { PlayerTitleBadge, PublicRoomState, TitleUnlockAnnouncement } from '../engine/types.ts';

export const LOCAL_TITLES_STORAGE_KEY = 'autobus_titles_local_v1';
const LOCAL_TITLES_UID = 'local_device';

export interface LocalMatchFeedback {
  matchId: string;
  eligible: boolean;
  reason?: 'not_finished' | 'incomplete_rounds' | 'too_few_players';
  playerCount: number;
  totalRounds: number;
  autobusPressedRounds: number;
  isWinner: boolean;
  uniquePercent: number;
  wrongPercent: number;
  emptySlots: number;
  qualifiedTitleIds: TitleId[];
  recordedAt: number;
}

interface StoredLocalTitlesPayload {
  version: 1;
  state: UserTitlesState;
  lastMatchFeedback: LocalMatchFeedback | null;
}

function toSafeCount(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100000, Math.floor(val)));
}

function sanitizeStoredState(raw: unknown): UserTitlesState {
  const empty = createEmptyUserTitlesState(LOCAL_TITLES_UID);
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Partial<UserTitlesState>;
  const rawCounts = (obj.counts ?? {}) as Partial<Record<TitleId, unknown>>;
  const counts: Record<TitleId, number> = {
    fast: toSafeCount(rawCounts.fast),
    knowledge: toSafeCount(rawCounts.knowledge),
    bluffer: toSafeCount(rawCounts.bluffer),
  };
  const tiers: Record<TitleId, TitleTier> = {
    fast: getTierForCount(counts.fast, TITLE_BY_ID.fast),
    knowledge: getTierForCount(counts.knowledge, TITLE_BY_ID.knowledge),
    bluffer: getTierForCount(counts.bluffer, TITLE_BY_ID.bluffer),
  };
  const equippedTitleId: TitleId | null =
    isValidTitleId(obj.equippedTitleId) && tiers[obj.equippedTitleId] !== 'none'
      ? obj.equippedTitleId
      : null;

  const processedMatchIds = Array.isArray(obj.processedMatchIds)
    ? obj.processedMatchIds.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-500)
    : [];

  const unlockHistory: TitleUnlockRecord[] = Array.isArray(obj.unlockHistory)
    ? obj.unlockHistory
        .filter((ev): ev is TitleUnlockRecord => {
          if (!ev || typeof ev !== 'object') return false;
          const rec = ev as Partial<TitleUnlockRecord>;
          return (
            typeof rec.eventId === 'string' &&
            isValidTitleId(rec.titleId) &&
            (rec.newTier === 'bronze' || rec.newTier === 'silver' || rec.newTier === 'gold')
          );
        })
        .slice(-100)
    : [];

  return {
    uid: LOCAL_TITLES_UID,
    counts,
    tiers,
    equippedTitleId,
    highestTier: computeHighestTier(tiers),
    processedMatchIds,
    unlockHistory,
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
  };
}

function sanitizeLastMatchFeedback(raw: unknown): LocalMatchFeedback | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<LocalMatchFeedback>;
  if (typeof obj.matchId !== 'string' || !obj.matchId) return null;
  const qualifiedTitleIds = Array.isArray(obj.qualifiedTitleIds)
    ? obj.qualifiedTitleIds.filter((id): id is TitleId => isValidTitleId(id))
    : [];
  return {
    matchId: obj.matchId,
    eligible: Boolean(obj.eligible),
    reason:
      obj.reason === 'not_finished' ||
      obj.reason === 'incomplete_rounds' ||
      obj.reason === 'too_few_players'
        ? obj.reason
        : undefined,
    playerCount: toSafeCount(obj.playerCount),
    totalRounds: toSafeCount(obj.totalRounds),
    autobusPressedRounds: toSafeCount(obj.autobusPressedRounds),
    isWinner: Boolean(obj.isWinner),
    uniquePercent: Math.min(100, toSafeCount(obj.uniquePercent)),
    wrongPercent: Math.min(100, toSafeCount(obj.wrongPercent)),
    emptySlots: toSafeCount(obj.emptySlots),
    qualifiedTitleIds,
    recordedAt:
      typeof obj.recordedAt === 'number' && Number.isFinite(obj.recordedAt)
        ? obj.recordedAt
        : Date.now(),
  };
}

function readPayload(): StoredLocalTitlesPayload {
  try {
    if (typeof localStorage === 'undefined') {
      return {
        version: 1,
        state: createEmptyUserTitlesState(LOCAL_TITLES_UID),
        lastMatchFeedback: null,
      };
    }
    const raw = localStorage.getItem(LOCAL_TITLES_STORAGE_KEY);
    if (!raw) {
      return {
        version: 1,
        state: createEmptyUserTitlesState(LOCAL_TITLES_UID),
        lastMatchFeedback: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredLocalTitlesPayload>;
    return {
      version: 1,
      state: sanitizeStoredState(parsed.state),
      lastMatchFeedback: sanitizeLastMatchFeedback(parsed.lastMatchFeedback),
    };
  } catch {
    return {
      version: 1,
      state: createEmptyUserTitlesState(LOCAL_TITLES_UID),
      lastMatchFeedback: null,
    };
  }
}

function writePayload(payload: StoredLocalTitlesPayload): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(LOCAL_TITLES_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function buildMatchIdForTitles(
  room: Pick<PublicRoomState, 'code' | 'createdAt' | 'matchNumber'>,
): string {
  const cleanCode = room.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'ROOM';
  const seq = Math.max(1, Math.floor(room.matchNumber ?? 1));
  const ts = Math.max(1, Math.floor(room.createdAt || Date.now()));
  return `${cleanCode}_m${seq}_${ts}`.slice(0, 128);
}

export function loadLocalTitlesState(): UserTitlesState {
  return readPayload().state;
}

export function fetchMyLocalTitles(): {
  summary: PublicTitleSummary;
  badge: PublicPlayerTitleBadge;
  unseenUnlocks: TitleUnlockRecord[];
  lastMatchFeedback: LocalMatchFeedback | null;
} {
  const payload = readPayload();
  const unseenUnlocks = payload.state.unlockHistory
    .filter((u) => !u.seenByOwner)
    .sort((a, b) => (a.unlockedAt ?? 0) - (b.unlockedAt ?? 0));

  return {
    summary: buildPublicTitleSummary(payload.state),
    badge: buildPublicTitleBadge(payload.state),
    unseenUnlocks,
    lastMatchFeedback: payload.lastMatchFeedback,
  };
}

export function equipLocalTitle(titleId: TitleId | null):
  | { ok: true; badge: PublicPlayerTitleBadge; summary: PublicTitleSummary }
  | { ok: false; error: string } {
  const payload = readPayload();
  const result = validateAndApplyEquipTitle(payload.state, titleId);
  if (!result.ok) return result;
  writePayload({
    ...payload,
    state: result.next,
  });
  return {
    ok: true,
    badge: buildPublicTitleBadge(result.next),
    summary: buildPublicTitleSummary(result.next),
  };
}

export function acknowledgeLocalTitleUnlocks(eventIds: string[]): void {
  const targetIds = new Set(eventIds.filter((id) => typeof id === 'string' && id.length > 0));
  if (targetIds.size === 0) return;

  const payload = readPayload();
  let changed = false;
  const nextHistory = payload.state.unlockHistory.map((ev) => {
    if (!ev.seenByOwner && targetIds.has(ev.eventId)) {
      changed = true;
      return { ...ev, seenByOwner: true };
    }
    return ev;
  });

  if (changed) {
    writePayload({
      ...payload,
      state: {
        ...payload.state,
        unlockHistory: nextHistory,
      },
    });
  }
}

export interface LocalRecordMatchOutcome {
  eligible: boolean;
  wasDuplicate: boolean;
  badge: PublicPlayerTitleBadge;
  summary: PublicTitleSummary;
  unlocked: TitleUnlockRecord[];
  announcements: TitleUnlockAnnouncement[];
  feedback: LocalMatchFeedback;
}

/**
 * Evaluates a completed match locally using the shared pure engine and persists
 * progress immediately to localStorage with per-matchId idempotency.
 */
export function recordCompletedMatchLocally(params: {
  room: PublicRoomState;
  playerId: string;
  playerName: string;
}): LocalRecordMatchOutcome {
  const { room, playerId, playerName } = params;
  const payload = readPayload();
  const matchId = buildMatchIdForTitles(room);
  const evaluation = evaluatePlayerMatchForTitles(room, playerId);
  const m = evaluation.metrics;
  const totalSlots = Math.max(0, m.totalSlots);
  const uniquePercent = totalSlots > 0 ? Math.floor((m.correctUniqueSlots * 100) / totalSlots) : 0;
  const wrongPercent = totalSlots > 0 ? Math.floor((m.wrongSlots * 100) / totalSlots) : 0;

  const feedback: LocalMatchFeedback = {
    matchId,
    eligible: evaluation.eligibleMatch,
    reason: evaluation.reason,
    playerCount: room.players.length,
    totalRounds: m.totalRounds,
    autobusPressedRounds: m.autobusPressedRounds,
    isWinner: m.isWinner,
    uniquePercent,
    wrongPercent,
    emptySlots: m.emptySlots,
    qualifiedTitleIds: evaluation.qualifiedTitleIds,
    recordedAt: Date.now(),
  };

  if (!evaluation.eligibleMatch) {
    // Save last-match feedback so the Titles screen explains why the match didn't count
    writePayload({
      ...payload,
      lastMatchFeedback: feedback,
    });
    return {
      eligible: false,
      wasDuplicate: false,
      badge: buildPublicTitleBadge(payload.state),
      summary: buildPublicTitleSummary(payload.state),
      unlocked: [],
      announcements: [],
      feedback,
    };
  }

  const applied = applyMatchQualificationToUser({
    current: payload.state,
    matchId,
    qualifiedTitleIds: evaluation.qualifiedTitleIds,
  });

  writePayload({
    version: 1,
    state: applied.next,
    lastMatchFeedback: applied.wasDuplicate ? payload.lastMatchFeedback ?? feedback : feedback,
  });

  const announcements: TitleUnlockAnnouncement[] = applied.unlocked.map((unlock) => ({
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
    wasDuplicate: applied.wasDuplicate,
    badge: buildPublicTitleBadge(applied.next),
    summary: buildPublicTitleSummary(applied.next),
    unlocked: applied.unlocked,
    announcements,
    feedback: applied.wasDuplicate ? payload.lastMatchFeedback ?? feedback : feedback,
  };
}

/**
 * Builds a read-only summary from another player's shared live-room badge
 * when tapping their trophy icon (progress details remain local on each player's device).
 */
export function buildPublicTitleSummaryFromBadge(
  badge: PlayerTitleBadge | null | undefined,
  displayName?: string,
): PublicTitleSummary {
  const safeHighest: TitleTier = badge?.highestTier ?? 'none';
  const equippedId =
    badge?.equippedTitleId && isValidTitleId(badge.equippedTitleId) ? badge.equippedTitleId : null;
  const equippedTier: UnlockedTitleTier | null =
    equippedId &&
    (badge?.equippedTitleTier === 'bronze' ||
      badge?.equippedTitleTier === 'silver' ||
      badge?.equippedTitleTier === 'gold')
      ? badge.equippedTitleTier
      : null;

  return {
    ...(displayName ? { displayName } : {}),
    highestTier: safeHighest,
    equippedTitleId: equippedId,
    equippedTitleName: equippedId ? TITLE_BY_ID[equippedId].name : null,
    equippedTitleTier: equippedTier,
    totalUnlockedTiers: 0,
    maxUnlockedTiers: TITLE_IDS.length * TITLES_CONFIG.tierOrder.length,
    entries: [],
  };
}

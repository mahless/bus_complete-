import {
  TITLE_BY_ID,
  TITLE_IDS,
  TITLES_CONFIG,
  type TitleDefinition,
  type TitleId,
  type TitleTier,
  type UnlockedTitleTier,
} from '../data/titlesConfig.ts';
import type { PublicRoomState, RoundScoreResult } from './types.ts';
import { makeAnswerKey } from './voting.ts';

export interface TitleProgressEntry {
  titleId: TitleId;
  qualifyingCount: number;
  tier: TitleTier;
  nextTier: UnlockedTitleTier | null;
  nextTarget: number | null;
  /** Progress ratio in [0, 1] toward the next tier (1 when already at gold) */
  progressRatio: number;
}

export interface TitleUnlockRecord {
  eventId: string;
  titleId: TitleId;
  titleName: string;
  newTier: UnlockedTitleTier;
  tierAdjective: string;
  qualifyingCount: number;
  unlockedAt: number;
  seenByOwner: boolean;
}

export interface UserTitlesState {
  uid: string;
  counts: Record<TitleId, number>;
  tiers: Record<TitleId, TitleTier>;
  equippedTitleId: TitleId | null;
  highestTier: TitleTier;
  processedMatchIds: string[];
  unlockHistory: TitleUnlockRecord[];
  updatedAt: number;
}

export interface PublicPlayerTitleBadge {
  highestTier: TitleTier;
  equippedTitleId: TitleId | null;
  equippedTitleName: string | null;
  equippedTitleTier: UnlockedTitleTier | null;
}

export interface PublicTitleSummary {
  displayName?: string;
  highestTier: TitleTier;
  equippedTitleId: TitleId | null;
  equippedTitleName: string | null;
  equippedTitleTier: UnlockedTitleTier | null;
  totalUnlockedTiers: number;
  maxUnlockedTiers: number;
  entries: TitleProgressEntry[];
}

export interface PlayerMatchSlotMetrics {
  playerId: string;
  totalRounds: number;
  categoriesCount: number;
  totalSlots: number;
  correctUniqueSlots: number;
  correctDuplicateSlots: number;
  wrongSlots: number;
  emptySlots: number;
  autobusPressedRounds: number;
  isWinner: boolean;
}

export interface MatchTitleEvaluationResult {
  eligibleMatch: boolean;
  reason?: 'not_finished' | 'incomplete_rounds' | 'too_few_players';
  metrics: PlayerMatchSlotMetrics;
  qualifiedTitleIds: TitleId[];
}

export function isValidTitleId(value: unknown): value is TitleId {
  return typeof value === 'string' && TITLE_IDS.includes(value as TitleId);
}

export function getTierForCount(count: number, def: TitleDefinition): TitleTier {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount >= def.thresholds.gold) return 'gold';
  if (safeCount >= def.thresholds.silver) return 'silver';
  if (safeCount >= def.thresholds.bronze) return 'bronze';
  return 'none';
}

export function computeHighestTier(tiers: Record<TitleId, TitleTier>): TitleTier {
  let best: TitleTier = 'none';
  for (const id of TITLE_IDS) {
    const tier = tiers[id] ?? 'none';
    if (TITLES_CONFIG.tierRank[tier] > TITLES_CONFIG.tierRank[best]) {
      best = tier;
    }
  }
  return best;
}

export function createEmptyUserTitlesState(uid: string, nowMs = Date.now()): UserTitlesState {
  return {
    uid,
    counts: {
      fast: 0,
      knowledge: 0,
      bluffer: 0,
    },
    tiers: {
      fast: 'none',
      knowledge: 'none',
      bluffer: 'none',
    },
    equippedTitleId: null,
    highestTier: 'none',
    processedMatchIds: [],
    unlockHistory: [],
    updatedAt: nowMs,
  };
}

export function buildTitleProgressEntry(titleId: TitleId, count: number): TitleProgressEntry {
  const def = TITLE_BY_ID[titleId];
  const safeCount = Math.max(0, Math.floor(count));
  const tier = getTierForCount(safeCount, def);

  if (tier === 'gold') {
    return {
      titleId,
      qualifyingCount: safeCount,
      tier,
      nextTier: null,
      nextTarget: def.thresholds.gold,
      progressRatio: 1,
    };
  }

  const nextTier: UnlockedTitleTier =
    tier === 'none' ? 'bronze' : tier === 'bronze' ? 'silver' : 'gold';
  const nextTarget = def.thresholds[nextTier];
  const prevTarget =
    tier === 'none' ? 0 : tier === 'bronze' ? def.thresholds.bronze : def.thresholds.silver;
  const span = Math.max(1, nextTarget - prevTarget);
  const ratio = Math.min(1, Math.max(0, (safeCount - prevTarget) / span));

  return {
    titleId,
    qualifyingCount: safeCount,
    tier,
    nextTier,
    nextTarget,
    progressRatio: ratio,
  };
}

export function countUnlockedTierLevels(tiers: Record<TitleId, TitleTier>): number {
  let total = 0;
  for (const id of TITLE_IDS) {
    total += TITLES_CONFIG.tierRank[tiers[id] ?? 'none'];
  }
  return total;
}

export function buildPublicTitleBadge(state: UserTitlesState | null | undefined): PublicPlayerTitleBadge {
  if (!state) {
    return {
      highestTier: 'none',
      equippedTitleId: null,
      equippedTitleName: null,
      equippedTitleTier: null,
    };
  }

  const highestTier = computeHighestTier(state.tiers);
  const equippedId =
    state.equippedTitleId && state.tiers[state.equippedTitleId] !== 'none'
      ? state.equippedTitleId
      : null;

  return {
    highestTier,
    equippedTitleId: equippedId,
    equippedTitleName: equippedId ? TITLE_BY_ID[equippedId].name : null,
    equippedTitleTier: equippedId ? (state.tiers[equippedId] as UnlockedTitleTier) : null,
  };
}

export function buildPublicTitleSummary(
  state: UserTitlesState | null | undefined,
  displayName?: string,
): PublicTitleSummary {
  const safeCounts: Record<TitleId, number> = state?.counts ?? {
    fast: 0,
    knowledge: 0,
    bluffer: 0,
  };
  const safeTiers: Record<TitleId, TitleTier> = state?.tiers ?? {
    fast: 'none',
    knowledge: 'none',
    bluffer: 'none',
  };
  const badge = buildPublicTitleBadge(state);
  const entries = TITLE_IDS.map((id) => buildTitleProgressEntry(id, safeCounts[id] ?? 0));

  return {
    ...(displayName ? { displayName } : {}),
    highestTier: badge.highestTier,
    equippedTitleId: badge.equippedTitleId,
    equippedTitleName: badge.equippedTitleName,
    equippedTitleTier: badge.equippedTitleTier,
    totalUnlockedTiers: countUnlockedTierLevels(safeTiers),
    maxUnlockedTiers: TITLE_IDS.length * TITLES_CONFIG.tierOrder.length,
    entries,
  };
}

export function formatTitleAnnouncement(
  playerName: string,
  titleId: TitleId,
  newTier: UnlockedTitleTier,
): string {
  const def = TITLE_BY_ID[titleId];
  const tierAdj = TITLES_CONFIG.tierAdjectives[newTier];
  const safeName = playerName.trim() || 'لاعب';
  return `${safeName} حصل على لقب ${def.name} ${tierAdj}`;
}

/**
 * Pure server-side evaluation of a single player's metrics across ALL rounds & slots
 * of an approved, completed match.
 *
 * Uses exact integer cross-multiplication for percentage checks so ratios like
 * 7/10 (70%), 9/10 (90%), and 8/10 (80%) never suffer floating-point rounding bugs.
 */
export function computePlayerMatchMetrics(
  room: Pick<PublicRoomState, 'players' | 'settings' | 'completedRounds'>,
  playerId: string,
): PlayerMatchSlotMetrics {
  const rounds: RoundScoreResult[] = room.completedRounds;
  const categories = room.settings.categories;
  const totalRounds = rounds.length;
  const categoriesCount = categories.length;

  let totalSlots = 0;
  let correctUniqueSlots = 0;
  let correctDuplicateSlots = 0;
  let wrongSlots = 0;
  let emptySlots = 0;
  let autobusPressedRounds = 0;

  for (const round of rounds) {
    if (round.endReason === 'autobus_complete' && round.endedByPlayerId === playerId) {
      autobusPressedRounds += 1;
    }

    for (const cat of categories) {
      totalSlots += 1;
      const evaluated = round.evaluatedAnswers[makeAnswerKey(playerId, cat.id)];
      if (!evaluated || evaluated.isEmpty) {
        emptySlots += 1;
        continue;
      }
      if (evaluated.isApproved) {
        if (evaluated.isDuplicate) {
          correctDuplicateSlots += 1;
        } else {
          correctUniqueSlots += 1;
        }
      } else {
        wrongSlots += 1;
      }
    }
  }

  let maxScore = -Infinity;
  for (const p of room.players) {
    if (p.totalScore > maxScore) {
      maxScore = p.totalScore;
    }
  }
  const player = room.players.find((p) => p.id === playerId);
  const isWinner = Boolean(player && maxScore > 0 && player.totalScore === maxScore);

  return {
    playerId,
    totalRounds,
    categoriesCount,
    totalSlots,
    correctUniqueSlots,
    correctDuplicateSlots,
    wrongSlots,
    emptySlots,
    autobusPressedRounds,
    isWinner,
  };
}

export function doesMetricsQualifyForTitle(
  metrics: PlayerMatchSlotMetrics,
  def: TitleDefinition,
): boolean {
  if (metrics.totalSlots <= 0 || metrics.totalRounds <= 0) return false;
  if (def.requiresWin && !metrics.isWinner) return false;
  if (def.requiresMajorityAutobusPress && metrics.autobusPressedRounds * 2 <= metrics.totalRounds) {
    return false;
  }
  if (def.requiresNoEmptySlots && metrics.emptySlots > 0) {
    return false;
  }
  if (
    def.minUniqueCorrectPercent !== null &&
    metrics.correctUniqueSlots * 100 < metrics.totalSlots * def.minUniqueCorrectPercent
  ) {
    return false;
  }
  if (
    def.minWrongPercent !== null &&
    metrics.wrongSlots * 100 < metrics.totalSlots * def.minWrongPercent
  ) {
    return false;
  }
  return true;
}

export function evaluatePlayerMatchForTitles(
  room: Pick<PublicRoomState, 'phase' | 'players' | 'settings' | 'completedRounds'>,
  playerId: string,
): MatchTitleEvaluationResult {
  const metrics = computePlayerMatchMetrics(room, playerId);

  if (room.phase !== 'finished') {
    return { eligibleMatch: false, reason: 'not_finished', metrics, qualifiedTitleIds: [] };
  }
  if (room.completedRounds.length < room.settings.totalRounds || room.completedRounds.length === 0) {
    return { eligibleMatch: false, reason: 'incomplete_rounds', metrics, qualifiedTitleIds: [] };
  }
  if (room.players.length < TITLES_CONFIG.minPlayersPerMatch) {
    return { eligibleMatch: false, reason: 'too_few_players', metrics, qualifiedTitleIds: [] };
  }

  const qualifiedTitleIds: TitleId[] = [];
  for (const def of TITLES_CONFIG.titles) {
    if (doesMetricsQualifyForTitle(metrics, def)) {
      qualifiedTitleIds.push(def.id);
    }
  }

  return { eligibleMatch: true, metrics, qualifiedTitleIds };
}

/**
 * Pure idempotent reducer applying a completed match's qualified titles to a user's record.
 * Never double-counts a matchId, and emits unlock events only when crossing into a strictly higher tier.
 */
export function applyMatchQualificationToUser(params: {
  current: UserTitlesState;
  matchId: string;
  qualifiedTitleIds: TitleId[];
  nowMs?: number;
}): {
  next: UserTitlesState;
  unlocked: TitleUnlockRecord[];
  wasDuplicate: boolean;
} {
  const { current, matchId, qualifiedTitleIds, nowMs = Date.now() } = params;

  if (current.processedMatchIds.includes(matchId)) {
    return { next: current, unlocked: [], wasDuplicate: true };
  }

  const nextCounts: Record<TitleId, number> = { ...current.counts };
  const nextTiers: Record<TitleId, TitleTier> = { ...current.tiers };
  const unlocked: TitleUnlockRecord[] = [];

  for (const titleId of new Set(qualifiedTitleIds)) {
    if (!isValidTitleId(titleId)) continue;
    const def = TITLE_BY_ID[titleId];
    const prevTier = nextTiers[titleId] ?? 'none';
    nextCounts[titleId] = (nextCounts[titleId] ?? 0) + 1;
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

  // Keep processedMatchIds bounded while preserving plenty of idempotency history
  const nextProcessed = [...current.processedMatchIds, matchId].slice(-500);
  const nextHistory = [...current.unlockHistory, ...unlocked].slice(-100);
  const nextHighest = computeHighestTier(nextTiers);

  const next: UserTitlesState = {
    ...current,
    counts: nextCounts,
    tiers: nextTiers,
    highestTier: nextHighest,
    processedMatchIds: nextProcessed,
    unlockHistory: nextHistory,
    updatedAt: nowMs,
  };

  return { next, unlocked, wasDuplicate: false };
}

export function validateAndApplyEquipTitle(
  current: UserTitlesState,
  titleId: TitleId | null,
  nowMs = Date.now(),
): { ok: true; next: UserTitlesState } | { ok: false; error: string } {
  if (titleId === null) {
    return {
      ok: true,
      next: {
        ...current,
        equippedTitleId: null,
        updatedAt: nowMs,
      },
    };
  }

  if (!isValidTitleId(titleId)) {
    return { ok: false, error: 'اللقب المطلوب غير صالح.' };
  }

  const tier = current.tiers[titleId] ?? 'none';
  if (tier === 'none') {
    return { ok: false, error: 'لا يمكن اختيار لقب لم يتم فتحه بعد.' };
  }

  return {
    ok: true,
    next: {
      ...current,
      equippedTitleId: titleId,
      updatedAt: nowMs,
    },
  };
}

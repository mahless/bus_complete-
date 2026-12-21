/**
 * Pure Surprise Challenge Engine for «أوتوبيس كومبليت».
 * Decoupled from React, Express, and Firestore so the exact same rules run identically
 * across unit tests, WebSocket server, and Firestore cloud rooms.
 */
import {
  QUESTION_BANK,
  type ChallengeQuestion,
  type QuestionCategoryId,
  type QuestionType,
} from '../data/questions/index.ts';
import { getSecureRandomInt, normalizeArabicAnswer, sanitizeAnswerText } from './arabic.ts';
import type {
  ActiveChallenge,
  ChallengeHistoryEntry,
  ChallengeMatchState,
  ChallengeQuestionSnapshot,
  ChallengeSubmission,
  Player,
} from './types.ts';

export const CHALLENGE_POINTS = 20;

/**
 * Returns the exact number of surprise challenges scheduled for a match:
 * - < 3 rounds: 0
 * - 3 rounds: 1
 * - 4–5 rounds: 2
 * - 6+ rounds: 3
 */
export function getChallengeCountForRounds(totalRounds: number): number {
  if (!Number.isFinite(totalRounds) || totalRounds < 3) return 0;
  if (totalRounds === 3) return 1;
  if (totalRounds <= 5) return 2;
  return 3;
}

/**
 * Secretly selects distinct round boundaries (after round 1 .. totalRounds - 1)
 * where surprise challenges will trigger between rounds.
 */
export function generateChallengeSchedule(
  totalRounds: number,
  randomFn?: () => number,
): number[] {
  const count = getChallengeCountForRounds(totalRounds);
  if (count === 0) return [];

  const availableGaps: number[] = [];
  for (let roundNum = 1; roundNum < totalRounds; roundNum++) {
    availableGaps.push(roundNum);
  }

  const picked: number[] = [];
  while (picked.length < count && availableGaps.length > 0) {
    const idx = getSecureRandomInt(availableGaps.length, randomFn);
    const [gap] = availableGaps.splice(idx, 1);
    picked.push(gap);
  }

  return picked.sort((a, b) => a - b);
}

/**
 * Creates a fresh match challenge state with a secret schedule for the configured rounds.
 * Preserves optional carried-over used question IDs across rematches until the bank nears exhaustion.
 */
export function createInitialChallengeMatchState(
  totalRounds: number,
  previousUsedQuestionIds: string[] = [],
  bank: readonly ChallengeQuestion[] = QUESTION_BANK,
  randomFn?: () => number,
): ChallengeMatchState {
  const scheduledAfterRounds = generateChallengeSchedule(totalRounds, randomFn);
  const validBankIds = new Set(bank.map((q) => q.id));
  const cleanPrev = previousUsedQuestionIds.filter((id) => validBankIds.has(id));
  // Reset carried-over IDs cleanly only when fewer than 30 fresh questions remain
  const carryOver = bank.length - cleanPrev.length >= 30 ? cleanPrev : [];

  return {
    totalChallenges: scheduledAfterRounds.length,
    scheduledAfterRounds,
    triggeredAfterRounds: [],
    usedQuestionIds: carryOver,
    recentTypes: [],
    recentCategories: [],
    activeChallenge: null,
    history: [],
  };
}

/**
 * Ensures a match's challengeState is structurally valid and never silently misses challenges
 * when an existing/legacy room resumes mid-match (without `challengeState`, with missing keys,
 * or with a stale schedule pointing only to rounds that have already passed).
 * Preserves valid existing secret schedules unchanged.
 */
export function ensureChallengeStateForMatch(
  existing: Partial<ChallengeMatchState> | null | undefined,
  totalRounds: number,
  currentCompletedRoundNumber: number,
  bank: readonly ChallengeQuestion[] = QUESTION_BANK,
  randomFn?: () => number,
): ChallengeMatchState {
  const targetCount = getChallengeCountForRounds(totalRounds);
  const validBankIds = new Set(bank.map((q) => q.id));

  const triggeredAfterRounds = Array.isArray(existing?.triggeredAfterRounds)
    ? Array.from(
        new Set(
          existing.triggeredAfterRounds.filter(
            (n): n is number => Number.isInteger(n) && n >= 1 && n < totalRounds,
          ),
        ),
      ).sort((a, b) => a - b)
    : [];

  const rawScheduled = Array.isArray(existing?.scheduledAfterRounds)
    ? Array.from(
        new Set(
          existing.scheduledAfterRounds.filter(
            (n): n is number => Number.isInteger(n) && n >= 1 && n < totalRounds,
          ),
        ),
      ).sort((a, b) => a - b)
    : [];

  const triggeredSet = new Set(triggeredAfterRounds);
  const upcomingScheduled = rawScheduled.filter(
    (n) => n >= currentCompletedRoundNumber && !triggeredSet.has(n),
  );

  const scheduledAfterRounds = [...rawScheduled];
  const deficit = targetCount - (triggeredAfterRounds.length + upcomingScheduled.length);

  if (deficit > 0 && currentCompletedRoundNumber < totalRounds) {
    const scheduledSet = new Set(scheduledAfterRounds);
    const remainingGaps: number[] = [];
    for (let r = Math.max(1, currentCompletedRoundNumber); r < totalRounds; r++) {
      if (!scheduledSet.has(r) && !triggeredSet.has(r)) {
        remainingGaps.push(r);
      }
    }

    let needed = deficit;
    while (needed > 0 && remainingGaps.length > 0) {
      const idx = getSecureRandomInt(remainingGaps.length, randomFn);
      const [gap] = remainingGaps.splice(idx, 1);
      scheduledAfterRounds.push(gap);
      needed -= 1;
    }
    scheduledAfterRounds.sort((a, b) => a - b);
  }

  const usedQuestionIds = Array.isArray(existing?.usedQuestionIds)
    ? existing.usedQuestionIds.filter((id): id is string => typeof id === 'string' && validBankIds.has(id))
    : [];
  const recentTypes = Array.isArray(existing?.recentTypes) ? [...existing.recentTypes] : [];
  const recentCategories = Array.isArray(existing?.recentCategories)
    ? [...existing.recentCategories]
    : [];
  const history = Array.isArray(existing?.history) ? [...existing.history] : [];

  return {
    totalChallenges: targetCount,
    scheduledAfterRounds,
    triggeredAfterRounds,
    usedQuestionIds,
    recentTypes,
    recentCategories,
    activeChallenge: existing?.activeChallenge ?? null,
    history,
  };
}

/**
 * Picks a non-repeating random question while maximizing variety across question types and domains.
 */
export function pickNextChallengeQuestion(params: {
  bank?: readonly ChallengeQuestion[];
  usedQuestionIds?: string[];
  recentTypes?: QuestionType[];
  recentCategories?: QuestionCategoryId[];
  randomFn?: () => number;
}): ChallengeQuestion | null {
  const bank = params.bank ?? QUESTION_BANK;
  if (bank.length === 0) return null;

  const usedSet = new Set(params.usedQuestionIds ?? []);
  let pool = bank.filter((q) => !usedSet.has(q.id));
  if (pool.length === 0) {
    pool = [...bank];
  }

  const lastType = params.recentTypes?.length
    ? params.recentTypes[params.recentTypes.length - 1]
    : null;
  const lastCategory = params.recentCategories?.length
    ? params.recentCategories[params.recentCategories.length - 1]
    : null;

  // Strongly prefer a different type AND different category from the immediately preceding challenge
  const bestPool = pool.filter(
    (q) => (!lastType || q.type !== lastType) && (!lastCategory || q.category !== lastCategory),
  );
  if (bestPool.length > 0) {
    return bestPool[getSecureRandomInt(bestPool.length, params.randomFn)];
  }

  // Next preference: avoid repeating the same question type back-to-back
  const diffTypePool = pool.filter((q) => !lastType || q.type !== lastType);
  if (diffTypePool.length > 0) {
    return diffTypePool[getSecureRandomInt(diffTypePool.length, params.randomFn)];
  }

  // Next preference: avoid repeating the same category back-to-back
  const diffCatPool = pool.filter((q) => !lastCategory || q.category !== lastCategory);
  if (diffCatPool.length > 0) {
    return diffCatPool[getSecureRandomInt(diffCatPool.length, params.randomFn)];
  }

  return pool[getSecureRandomInt(pool.length, params.randomFn)];
}

function normalizeArabicDigits(text: string): string {
  return text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function normalizeChallengeAnswer(raw: string): string {
  return normalizeArabicAnswer(normalizeArabicDigits(raw));
}

/**
 * Strips leading Arabic definite article «ال» for lenient hint matching (e.g. 'القاهرة' ≈ 'قاهرة').
 */
function stripDefiniteArticle(normalized: string): string {
  if (normalized.startsWith('ال') && normalized.length > 3) {
    return normalized.slice(2);
  }
  return normalized;
}

/**
 * Provides the HOST with an informational match hint ('exact' | 'close' | 'mismatch').
 * NEVER auto-awards points — the host always makes the final approval decision.
 */
export function evaluateChallengeAnswerHint(
  question: ChallengeQuestionSnapshot,
  rawAnswer: string,
): 'exact' | 'close' | 'mismatch' {
  const norm = normalizeChallengeAnswer(rawAnswer);
  if (!norm) return 'mismatch';

  const candidates = [question.correctAnswer, ...(question.acceptedAnswers ?? [])]
    .map((c) => normalizeChallengeAnswer(c))
    .filter(Boolean);

  if (candidates.includes(norm)) return 'exact';

  const bareNorm = stripDefiniteArticle(norm);
  for (const cand of candidates) {
    const bareCand = stripDefiniteArticle(cand);
    if (bareCand === bareNorm) return 'exact';
    if (
      norm.length >= 3 &&
      cand.length >= 3 &&
      (cand.includes(norm) || norm.includes(cand))
    ) {
      return 'close';
    }
  }

  return 'mismatch';
}

export function sortChallengeSubmissions(
  submissions: ChallengeSubmission[],
): ChallengeSubmission[] {
  return [...submissions].sort((a, b) => {
    if (a.submittedAt !== b.submittedAt) return a.submittedAt - b.submittedAt;
    return a.playerId.localeCompare(b.playerId);
  });
}

function toQuestionSnapshot(q: ChallengeQuestion): ChallengeQuestionSnapshot {
  const snapshot: ChallengeQuestionSnapshot = {
    id: q.id,
    category: q.category,
    type: q.type,
    question: q.question,
    correctAnswer: q.correctAnswer,
    difficulty: q.difficulty,
    source: q.source,
  };
  if (q.acceptedAnswers && q.acceptedAnswers.length > 0) {
    snapshot.acceptedAnswers = [...q.acceptedAnswers];
  }
  if (q.options) {
    snapshot.options = [...q.options] as [string, string, string];
  }
  if (q.targetLetter) {
    snapshot.targetLetter = q.targetLetter;
  }
  return snapshot;
}

/**
 * Checks whether a surprise challenge should trigger right after `completedRoundNumber`.
 * Returns `true` only when:
 * - match has not finished (`completedRoundNumber < totalRounds`)
 * - no challenge is currently active
 * - `completedRoundNumber` is in the secret schedule and has not triggered yet
 */
export function shouldTriggerChallengeAfterRound(
  challengeState: ChallengeMatchState | undefined,
  completedRoundNumber: number,
  totalRounds: number,
): boolean {
  if (!challengeState) return false;
  if (completedRoundNumber >= totalRounds) return false;
  if (challengeState.activeChallenge) return false;
  if (!Array.isArray(challengeState.scheduledAfterRounds)) return false;
  if (!challengeState.scheduledAfterRounds.includes(completedRoundNumber)) return false;
  if (
    Array.isArray(challengeState.triggeredAfterRounds) &&
    challengeState.triggeredAfterRounds.includes(completedRoundNumber)
  ) {
    return false;
  }
  return true;
}

/**
 * Starts a surprise challenge in place (immutable update pattern returns updated state).
 */
export function triggerSurpriseChallengeInPlace(params: {
  challengeState: ChallengeMatchState;
  afterRoundNumber: number;
  nowMs?: number;
  bank?: readonly ChallengeQuestion[];
  randomFn?: () => number;
}): ActiveChallenge | null {
  const { challengeState, afterRoundNumber } = params;
  // Never start a second challenge before the previous one finishes and is resolved
  if (challengeState.activeChallenge) return null;
  if (!Array.isArray(challengeState.triggeredAfterRounds)) {
    challengeState.triggeredAfterRounds = [];
  }
  if (!Array.isArray(challengeState.usedQuestionIds)) {
    challengeState.usedQuestionIds = [];
  }
  if (!Array.isArray(challengeState.recentTypes)) {
    challengeState.recentTypes = [];
  }
  if (!Array.isArray(challengeState.recentCategories)) {
    challengeState.recentCategories = [];
  }
  if (challengeState.triggeredAfterRounds.includes(afterRoundNumber)) return null;

  const picked = pickNextChallengeQuestion({
    bank: params.bank,
    usedQuestionIds: challengeState.usedQuestionIds,
    recentTypes: challengeState.recentTypes,
    recentCategories: challengeState.recentCategories,
    randomFn: params.randomFn,
  });
  if (!picked) return null;

  const now = params.nowMs ?? Date.now();
  const sequenceNumber = challengeState.triggeredAfterRounds.length + 1;
  const active: ActiveChallenge = {
    id: `chl_${afterRoundNumber}_${sequenceNumber}_${now}`,
    afterRoundNumber,
    sequenceNumber,
    totalChallenges: challengeState.totalChallenges,
    question: toQuestionSnapshot(picked),
    startedAt: now,
    status: 'active',
    submissions: [],
    winnerPlayerId: null,
    winnerPlayerName: null,
    pointsAwarded: 0,
    pointsApplied: false,
    resolvedAt: null,
    resolutionReason: null,
  };

  challengeState.triggeredAfterRounds.push(afterRoundNumber);
  challengeState.usedQuestionIds.push(picked.id);
  challengeState.recentTypes.push(picked.type);
  challengeState.recentCategories.push(picked.category);
  challengeState.activeChallenge = active;
  return active;
}

/**
 * Records a player's answer once for the active challenge, preserving exact arrival order.
 */
export function applyChallengeSubmission(params: {
  active: ActiveChallenge;
  player: Player;
  rawAnswer: string;
  nowMs?: number;
}): { ok: true; submission: ChallengeSubmission } | { ok: false; error: string } {
  const { active, player } = params;
  if (active.status !== 'active') {
    return { ok: false, error: 'انتهى هذا التحدي بالفعل.' };
  }

  const alreadySubmitted = active.submissions.some((s) => s.playerId === player.id);
  if (alreadySubmitted) {
    return { ok: false, error: 'لقد أرسلت إجابتك بالفعل في هذا التحدي.' };
  }

  const cleaned = sanitizeAnswerText(params.rawAnswer, 100);
  const normalized = normalizeChallengeAnswer(cleaned);
  if (!normalized) {
    return { ok: false, error: 'اكتب إجابتك أولًا قبل الإرسال.' };
  }

  const submittedAt = params.nowMs ?? Date.now();
  const submission: ChallengeSubmission = {
    playerId: player.id,
    playerName: player.name,
    avatarId: player.avatarId,
    answer: cleaned,
    normalizedAnswer: normalized,
    submittedAt,
    order: active.submissions.length + 1,
    status: 'pending',
    reviewedAt: null,
  };

  active.submissions = sortChallengeSubmissions([...active.submissions, submission]).map(
    (s, idx) => ({
      ...s,
      order: idx + 1,
    }),
  );

  const saved = active.submissions.find((s) => s.playerId === player.id)!;
  return { ok: true, submission: saved };
}

/**
 * Returns the current earliest pending contender who holds priority for the +20 reward.
 */
export function getNextPendingSubmission(
  active: ActiveChallenge,
): ChallengeSubmission | null {
  const ordered = sortChallengeSubmissions(active.submissions);
  return ordered.find((s) => s.status === 'pending') ?? null;
}

/**
 * Host-only decision on a submitted challenge answer:
 * - Approving awards exactly 20 points ONCE, resolves the challenge, and appends to history.
 * - Rejecting marks that submission rejected so the next fastest submission gets priority.
 */
export function applyHostChallengeDecision(params: {
  challengeState: ChallengeMatchState;
  players: Player[];
  hostId: string;
  actorId: string;
  targetPlayerId: string;
  approve: boolean;
  nowMs?: number;
}): { ok: true } | { ok: false; error: string } {
  const { challengeState, players, hostId, actorId, targetPlayerId, approve } = params;
  if (actorId !== hostId) {
    return { ok: false, error: 'المضيف فقط يمكنه اعتماد أو رفض إجابات التحدي.' };
  }

  const active = challengeState.activeChallenge;
  if (!active || active.status !== 'active') {
    return { ok: false, error: 'لا يوجد تحدٍ نشط حاليًا.' };
  }

  // Single-execution guard: never award points twice for the same challenge
  if (active.pointsApplied || active.winnerPlayerId !== null) {
    return { ok: false, error: 'تم اعتماد فائز لهذا التحدي بالفعل.' };
  }

  const submission = active.submissions.find((s) => s.playerId === targetPlayerId);
  if (!submission) {
    return { ok: false, error: 'لم يتم العثور على إجابة هذا اللاعب.' };
  }

  const now = params.nowMs ?? Date.now();

  if (!approve) {
    if (submission.status === 'rejected') {
      return { ok: true };
    }
    submission.status = 'rejected';
    submission.reviewedAt = now;
    return { ok: true };
  }

  // Approve this player's answer and award 20 points atomically once
  submission.status = 'approved';
  submission.reviewedAt = now;

  const winnerPlayer = players.find((p) => p.id === targetPlayerId);
  if (winnerPlayer) {
    winnerPlayer.totalScore += CHALLENGE_POINTS;
  }

  active.status = 'resolved';
  active.winnerPlayerId = targetPlayerId;
  active.winnerPlayerName = winnerPlayer?.name ?? submission.playerName;
  active.pointsAwarded = CHALLENGE_POINTS;
  active.pointsApplied = true;
  active.resolvedAt = now;
  active.resolutionReason = 'winner_approved';

  const historyEntry: ChallengeHistoryEntry = {
    id: active.id,
    afterRoundNumber: active.afterRoundNumber,
    questionId: active.question.id,
    category: active.question.category,
    type: active.question.type,
    question: active.question.question,
    correctAnswer: active.question.correctAnswer,
    winnerPlayerId: active.winnerPlayerId,
    winnerPlayerName: active.winnerPlayerName,
    winningAnswer: submission.answer,
    pointsAwarded: CHALLENGE_POINTS,
    resolvedAt: now,
    resolutionReason: 'winner_approved',
  };
  challengeState.history.push(historyEntry);

  return { ok: true };
}

/**
 * Host-only action to close a challenge when no player submitted a correct answer (0 pts awarded).
 */
export function closeChallengeWithoutWinner(params: {
  challengeState: ChallengeMatchState;
  hostId: string;
  actorId: string;
  nowMs?: number;
}): { ok: true } | { ok: false; error: string } {
  const { challengeState, hostId, actorId } = params;
  if (actorId !== hostId) {
    return { ok: false, error: 'المضيف فقط يمكنه إنهاء التحدي.' };
  }

  const active = challengeState.activeChallenge;
  if (!active || active.status !== 'active') {
    return { ok: false, error: 'لا يوجد تحدٍ نشط حاليًا.' };
  }

  const now = params.nowMs ?? Date.now();
  active.status = 'resolved';
  active.winnerPlayerId = null;
  active.winnerPlayerName = null;
  active.pointsAwarded = 0;
  active.pointsApplied = true;
  active.resolvedAt = now;
  active.resolutionReason = 'no_correct_answer';

  challengeState.history.push({
    id: active.id,
    afterRoundNumber: active.afterRoundNumber,
    questionId: active.question.id,
    category: active.question.category,
    type: active.question.type,
    question: active.question.question,
    correctAnswer: active.question.correctAnswer,
    winnerPlayerId: null,
    winnerPlayerName: null,
    winningAnswer: null,
    pointsAwarded: 0,
    resolvedAt: now,
    resolutionReason: 'no_correct_answer',
  });

  return { ok: true };
}

/**
 * Dismisses a resolved challenge so players return cleanly to the ResultsScreen leaderboard.
 */
export function dismissResolvedChallenge(params: {
  challengeState: ChallengeMatchState | undefined;
  hostId: string;
  actorId: string;
}): { ok: true } | { ok: false; error: string } {
  if (params.actorId !== params.hostId) {
    return { ok: false, error: 'المضيف فقط يمكنه متابعة المباراة.' };
  }
  const active = params.challengeState?.activeChallenge;
  if (!active) return { ok: true };
  if (active.status !== 'resolved') {
    return { ok: false, error: 'يجب اعتماد نتيجة التحدي أولًا قبل المتابعة.' };
  }
  params.challengeState!.activeChallenge = null;
  return { ok: true };
}

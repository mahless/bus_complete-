import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  doesAnswerStartWithLetter,
  normalizeArabicAnswer,
  PLAYABLE_ARABIC_LETTERS,
  pickNextArabicLetter,
  sanitizeAnswerText,
  sanitizeUsedLetters,
} from '../engine/arabic.ts';
import {
  applyChallengeSubmission,
  applyHostChallengeDecision,
  closeChallengeWithoutWinner,
  createInitialChallengeMatchState,
  dismissResolvedChallenge,
  ensureChallengeStateForMatch,
  shouldTriggerChallengeAfterRound,
  triggerSurpriseChallengeInPlace,
} from '../engine/challenges.ts';
import { cloneDefaultCategories, validateCategoriesList } from '../engine/categories.ts';
import { scoreRound } from '../engine/scoring.ts';
import type {
  AnswerEntry,
  AvatarId,
  Category,
  Player,
  PlayerTitleBadge,
  PublicRoomState,
  RoundEndReason,
  RoundState,
  TitleUnlockAnnouncement,
} from '../engine/types.ts';
import {
  DEFAULT_SCORING_RULES,
  makeAnswerKey,
  validateVoteAttempt,
} from '../engine/voting.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type { ConnectionState } from './realtimeClient.ts';
import {
  buildInitialActivityLogData,
  logActivityJoin,
  logActivityUpdate,
  ROOM_ACTIVITY_COLLECTION,
} from './roomActivityLog.ts';
import { loadRoundDrafts } from './sessionStorage.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FIXED_ROUND_DURATION_SEC = 120;
const LETTER_DRAW_DURATION_MS = 4000;
const HOST_HEARTBEAT_INTERVAL_MS = 40_000;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 10;
const MAX_PLAYERS_PER_ROOM = 16;

const TRANSIENT_FIRESTORE_CODES = new Set([
  'aborted',
  'unavailable',
  'deadline-exceeded',
  'failed-precondition',
  'resource-exhausted',
  'internal',
  'unknown',
]);

function isTransientFirestoreError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '').toLowerCase() : '';
  if (TRANSIENT_FIRESTORE_CODES.has(code)) return true;
  const msg = 'message' in error ? String((error as { message?: unknown }).message ?? '').toLowerCase() : '';
  return (
    msg.includes('aborted') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('contention') ||
    msg.includes('deadline') ||
    msg.includes('failed-precondition')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mergeDraftMaps(
  primary: Record<string, string>,
  fallback: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = {};
  const keys = new Set([...Object.keys(fallback), ...Object.keys(primary)]);
  for (const key of keys) {
    const pVal = (primary[key] ?? '').trim();
    const fVal = (fallback[key] ?? '').trim();
    if (pVal.length > 0 && fVal.length > 0) {
      merged[key] = pVal.length >= fVal.length ? primary[key] : fallback[key];
    } else if (pVal.length > 0) {
      merged[key] = primary[key];
    } else if (fVal.length > 0) {
      merged[key] = fallback[key];
    }
  }
  return merged;
}

type StoredRoomState = Omit<PublicRoomState, 'serverNow'>;

interface LiveRoomDoc {
  code: string;
  hostUid: string;
  memberUids: string[];
  phase: PublicRoomState['phase'];
  stateJson: string;
}

export interface ActiveRoomSummary {
  code: string;
  phase: PublicRoomState['phase'];
  playerCount: number;
  isHost: boolean;
  updatedAt: number;
  transport: 'firestore' | 'ws';
}

export interface FirestoreRoomCallbacks {
  onRoomState: (room: PublicRoomState, serverOffsetMs: number) => void;
  onRoundLocked: (info: {
    roundNumber?: number;
    reason: RoundEndReason;
    endedByPlayerId: string | null;
    endedByName: string | null;
  }) => void;
  onRoomLeft: () => void;
  onError: (code: string, message: string) => void;
  onConnectionChange: (state: ConnectionState) => void;
  onAnswerSyncState?: (syncing: boolean) => void;
  onTitleUnlocked?: (announcement: TitleUnlockAnnouncement) => void;
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function sanitizeName(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
}

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function parseState(docData: LiveRoomDoc): StoredRoomState | null {
  try {
    return JSON.parse(docData.stateJson) as StoredRoomState;
  } catch {
    return null;
  }
}

function toPublicState(state: StoredRoomState): PublicRoomState {
  return {
    ...state,
    serverNow: Date.now(),
  };
}

function mergePlayerAnswersIntoRound(
  round: RoundState,
  categories: Category[],
  playerId: string,
  answersByCategory: Record<string, string>,
  preserveExistingNonEmpty = false,
): boolean {
  const now = Date.now();
  let changed = false;
  for (const cat of categories) {
    if (!(cat.id in answersByCategory)) continue;
    const rawText = sanitizeAnswerText(answersByCategory[cat.id] ?? '');
    const normalizedText = normalizeArabicAnswer(rawText);
    const key = makeAnswerKey(playerId, cat.id);
    const existing = round.answers[key];

    if (preserveExistingNonEmpty && !normalizedText && existing && !existing.isEmpty) {
      continue;
    }
    if (
      existing &&
      existing.rawText === rawText &&
      existing.normalizedText === normalizedText &&
      existing.isEmpty === !normalizedText
    ) {
      continue;
    }

    const entry: AnswerEntry = {
      playerId,
      categoryId: cat.id,
      rawText,
      normalizedText,
      isEmpty: !normalizedText,
      startsWithLetter: normalizedText ? doesAnswerStartWithLetter(rawText, round.letter) : false,
      updatedAt: now,
    };
    round.answers[key] = entry;
    changed = true;
  }
  return changed;
}

function finalizeRoundScoreInPlace(state: StoredRoomState): void {
  const round = state.currentRound;
  if (!round || round.status !== 'reviewing') return;

  const scoreResult = scoreRound({
    round,
    players: state.players,
    rules: state.settings.scoringRules,
    hostId: state.hostId,
  });

  round.status = 'scored';
  round.votingClosed = true;
  round.scoreResult = scoreResult;
  state.completedRounds.push(scoreResult);

  for (const summary of scoreResult.playerSummaries) {
    const player = state.players.find((p) => p.id === summary.playerId);
    if (player) {
      player.totalScore += summary.roundPoints;
    }
  }

  const isFinalRound = round.roundNumber >= state.settings.totalRounds;
  state.phase = isFinalRound ? 'finished' : 'results';

  if (!isFinalRound) {
    state.challengeState = ensureChallengeStateForMatch(
      state.challengeState,
      state.settings.totalRounds,
      round.roundNumber,
    );
    if (
      shouldTriggerChallengeAfterRound(
        state.challengeState,
        round.roundNumber,
        state.settings.totalRounds,
      )
    ) {
      triggerSurpriseChallengeInPlace({
        challengeState: state.challengeState,
        afterRoundNumber: round.roundNumber,
        nowMs: Date.now(),
      });
    }
  }

  state.updatedAt = Date.now();
}

export class FirestoreRoomClient {
  private callbacks: FirestoreRoomCallbacks;
  private unsub: Unsubscribe | null = null;
  private activeRoomCode: string | null = null;
  private activeUid: string | null = null;
  private connectionId = 0;
  private bufferedDrafts: Record<string, string> = {};
  private bufferedRoundNumber = -1;
  private submittedRoundNumber = -1;
  private inFlightFlushRound = -1;
  private flushAttemptsByRound = new Map<number, number>();
  private notifiedLockedRound = -1;
  private lastRoomState: StoredRoomState | null = null;
  private roundTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private hostHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private networkCleanup: (() => void) | null = null;
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private pendingVotes: Record<string, boolean> = {};
  private pendingDuplicates: Record<string, boolean> = {};
  private pendingVotesRound = -1;
  private voteFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private seenTitleAnnouncementIds = new Set<string>();

  constructor(callbacks: FirestoreRoomCallbacks) {
    this.callbacks = callbacks;
  }

  public async createRoom(params: {
    uid: string;
    playerName: string;
    avatarId: AvatarId;
    totalRounds?: number;
    initialUsedLetters?: unknown;
    initialTitleBadge?: PlayerTitleBadge;
  }): Promise<{ ok: true; room: PublicRoomState } | { ok: false; error: string }> {
    const name = sanitizeName(params.playerName);
    if (!name) return { ok: false, error: 'يرجى إدخال اسمك أولًا.' };

    const totalRounds = Math.min(
      MAX_ROUNDS,
      Math.max(MIN_ROUNDS, Number.isFinite(params.totalRounds) ? Math.round(params.totalRounds!) : 3),
    );

    const now = Date.now();
    let code = generateRoomCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidateRef = doc(db, 'liveRooms', code);
      const snap = await getDoc(candidateRef);
      if (!snap.exists()) break;
      code = generateRoomCode();
    }

    const hostPlayer: Player = {
      id: params.uid,
      name,
      avatarId: params.avatarId,
      isHost: true,
      isOnline: true,
      isReady: true,
      totalScore: 0,
      joinedAt: now,
      lastSeenAt: now,
      ...(params.initialTitleBadge ? { titleBadge: params.initialTitleBadge } : {}),
    };

    const state: StoredRoomState = {
      code,
      phase: 'lobby',
      hostId: params.uid,
      createdAt: now,
      updatedAt: now,
      matchNumber: 1,
      usedLetters: sanitizeUsedLetters(params.initialUsedLetters),
      settings: {
        totalRounds,
        roundDurationSec: FIXED_ROUND_DURATION_SEC,
        categories: cloneDefaultCategories(),
        scoringRules: { ...DEFAULT_SCORING_RULES },
      },
      players: [hostPlayer],
      currentRound: null,
      completedRounds: [],
      challengeState: createInitialChallengeMatchState(totalRounds),
      titleAnnouncements: [],
    };

    const path = `liveRooms/${code}`;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'liveRooms', code), {
        code,
        hostUid: params.uid,
        memberUids: [params.uid],
        phase: 'lobby',
        stateJson: JSON.stringify(state),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, ROOM_ACTIVITY_COLLECTION, code),
        buildInitialActivityLogData({
          roomCode: code,
          hostUid: params.uid,
          hostName: name,
          nowMs: now,
        }),
      );
      await batch.commit();
      return { ok: true, room: toPublicState(state) };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  public async joinRoom(params: {
    uid: string;
    code: string;
    playerName: string;
    avatarId: AvatarId;
    initialTitleBadge?: PlayerTitleBadge;
  }): Promise<{ ok: true; room: PublicRoomState } | { ok: false; error: string }> {
    const name = sanitizeName(params.playerName);
    if (!name) return { ok: false, error: 'يرجى إدخال اسمك أولًا.' };

    const code = normalizeCode(params.code);
    if (code.length < 4) return { ok: false, error: 'أدخل رمز الغرفة بشكل صحيح.' };

    const ref = doc(db, 'liveRooms', code);
    try {
      const resultState = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error('ROOM_NOT_FOUND');
        }
        const docData = snap.data() as LiveRoomDoc;
        const state = parseState(docData);
        if (!state) {
          throw new Error('ROOM_CORRUPT');
        }

        const alreadyMember = docData.memberUids.includes(params.uid);
        if (!alreadyMember) {
          if (state.phase === 'playing' || state.phase === 'reviewing') {
            throw new Error('ROUND_IN_PROGRESS');
          }
          if (docData.memberUids.length >= MAX_PLAYERS_PER_ROOM) {
            throw new Error('ROOM_FULL');
          }
        }

        const now = Date.now();
        const existingPlayer = state.players.find((p) => p.id === params.uid);
        if (existingPlayer) {
          existingPlayer.name = name;
          existingPlayer.avatarId = params.avatarId;
          existingPlayer.isOnline = true;
          existingPlayer.lastSeenAt = now;
          if (params.initialTitleBadge) {
            existingPlayer.titleBadge = params.initialTitleBadge;
          }
        } else {
          state.players.push({
            id: params.uid,
            name,
            avatarId: params.avatarId,
            isHost: false,
            isOnline: true,
            isReady: false,
            totalScore: 0,
            joinedAt: now,
            lastSeenAt: now,
            ...(params.initialTitleBadge ? { titleBadge: params.initialTitleBadge } : {}),
          });
        }
        state.updatedAt = now;

        if (alreadyMember) {
          tx.update(ref, {
            phase: state.phase,
            stateJson: JSON.stringify(state),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(ref, {
            memberUids: [...docData.memberUids, params.uid],
            stateJson: JSON.stringify(state),
            updatedAt: serverTimestamp(),
          });
        }

        return state;
      });

      void logActivityJoin({
        roomCode: code,
        uid: params.uid,
        playerName: name,
        phase: resultState.phase,
        roundsPlayed: resultState.completedRounds.length,
      });

      return { ok: true, room: toPublicState(resultState) };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'ROOM_NOT_FOUND') {
        return { ok: false, error: 'لم يتم العثور على غرفة بهذا الرمز، تأكد من الرمز وحاول مجددًا.' };
      }
      if (msg === 'ROUND_IN_PROGRESS') {
        return { ok: false, error: 'لا يمكن الانضمام أثناء جولة جارية، انتظر انتهاء الجولة الحالية.' };
      }
      if (msg === 'ROOM_FULL') {
        return { ok: false, error: 'الغرفة ممتلئة بالحد الأقصى من اللاعبين.' };
      }
      handleFirestoreError(error, OperationType.UPDATE, `liveRooms/${code}`);
    }
  }

  public async reconnectRoom(params: {
    uid: string;
    code: string;
  }): Promise<{ ok: true; room: PublicRoomState } | { ok: false; error: string }> {
    const code = normalizeCode(params.code);
    if (code.length < 4) return { ok: false, error: 'رمز الغرفة غير صالح.' };

    const ref = doc(db, 'liveRooms', code);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        return { ok: false, error: 'انتهت هذه الغرفة ولم تعد متاحة.' };
      }
      const docData = snap.data() as LiveRoomDoc;
      if (!docData.memberUids.includes(params.uid)) {
        return { ok: false, error: 'لم تعد عضوًا في هذه الغرفة.' };
      }
      const state = parseState(docData);
      if (!state) {
        return { ok: false, error: 'تعذر استعادة بيانات الغرفة.' };
      }
      return { ok: true, room: toPublicState(state) };
    } catch {
      return { ok: false, error: 'تعذر استعادة الجلسة، حاول مجددًا.' };
    }
  }

  public connect(roomCode: string, uid: string): void {
    this.disconnect();
    const currentConnId = ++this.connectionId;
    this.activeRoomCode = normalizeCode(roomCode);
    this.activeUid = uid;
    this.bufferedDrafts = {};
    this.bufferedRoundNumber = -1;
    this.submittedRoundNumber = -1;
    this.inFlightFlushRound = -1;
    this.flushAttemptsByRound.clear();
    this.notifiedLockedRound = -1;
    this.lastRoomState = null;
    this.callbacks.onConnectionChange('connecting');
    this.callbacks.onAnswerSyncState?.(false);

    // Automatically recover and flush pending answers when mobile regains signal or wakes from background
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const handleRecovery = () => {
        if (this.connectionId !== currentConnId) return;
        if (document.visibilityState === 'hidden') return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        const latest = this.lastRoomState;
        if (latest && latest.phase === 'reviewing' && latest.currentRound) {
          this.flushAttemptsByRound.delete(latest.currentRound.roundNumber);
          this.ensureAnswersFlushedForReview(latest, uid);
          if (Object.keys(this.pendingVotes).length > 0 || Object.keys(this.pendingDuplicates).length > 0) {
            void this.flushPendingVotes();
          }
        }
      };
      window.addEventListener('online', handleRecovery);
      document.addEventListener('visibilitychange', handleRecovery);
      this.networkCleanup = () => {
        window.removeEventListener('online', handleRecovery);
        document.removeEventListener('visibilitychange', handleRecovery);
      };
    }

    const ref = doc(db, 'liveRooms', this.activeRoomCode);
    this.unsub = onSnapshot(
      ref,
      (snap) => {
        if (this.connectionId !== currentConnId) return;
        if (!snap.exists()) {
          this.disconnect();
          this.callbacks.onError(
            'ROOM_DELETED',
            'تم حذف الغرفة من قِبل المضيف، وتم قطع الاتصال عن جميع اللاعبين.',
          );
          return;
        }
        const docData = snap.data() as LiveRoomDoc;
        if (!docData.memberUids.includes(uid)) {
          this.disconnect();
          this.callbacks.onRoomLeft();
          return;
        }
        const state = parseState(docData);
        if (!state) return;

        this.lastRoomState = state;
        this.callbacks.onConnectionChange('connected');
        const publicRoom = toPublicState(state);
        this.callbacks.onRoomState(publicRoom, 0);

        // Isolate drafts per round & manage clock-skew-safe local round timeout during playing phase
        if (state.phase === 'playing' && state.currentRound?.status === 'playing') {
          const roundNum = state.currentRound.roundNumber;
          if (this.bufferedRoundNumber !== roundNum) {
            this.bufferedDrafts = loadRoundDrafts(state.code, roundNum);
            this.bufferedRoundNumber = roundNum;
            this.submittedRoundNumber = -1;
            this.flushAttemptsByRound.delete(roundNum);
          }
          this.callbacks.onAnswerSyncState?.(false);
          this.armLocalRoundTimeout(
            roundNum,
            state.currentRound.endsAt,
            state.hostId === uid,
          );
        } else {
          this.clearLocalRoundTimeout();
        }

        // Notify once when round locks & guarantee this player's typed answers arrive in Firestore
        if (state.phase === 'reviewing' && state.currentRound) {
          const round = state.currentRound;
          if (this.notifiedLockedRound !== round.roundNumber) {
            this.notifiedLockedRound = round.roundNumber;
            const endedByName = round.endedByPlayerId
              ? state.players.find((p) => p.id === round.endedByPlayerId)?.name ?? null
              : null;
            this.callbacks.onRoundLocked({
              roundNumber: round.roundNumber,
              reason: round.endReason ?? 'autobus_complete',
              endedByPlayerId: round.endedByPlayerId,
              endedByName,
            });
          }

          this.ensureAnswersFlushedForReview(state, uid);
        } else if (state.phase !== 'playing') {
          this.callbacks.onAnswerSyncState?.(false);
        }

        // Dispatch new title unlock announcements once per eventId
        if (Array.isArray(state.titleAnnouncements) && state.titleAnnouncements.length > 0) {
          for (const ann of state.titleAnnouncements) {
            if (!ann || typeof ann.eventId !== 'string') continue;
            if (this.seenTitleAnnouncementIds.has(ann.eventId)) continue;
            this.seenTitleAnnouncementIds.add(ann.eventId);
            this.callbacks.onTitleUnlocked?.(ann);
          }
        }

        // Maintain lightweight host-only heartbeat during idle phases so server-enforced host takeover never triggers while host is active
        const shouldHeartbeat =
          state.hostId === uid &&
          (state.phase === 'lobby' || state.phase === 'reviewing' || state.phase === 'results');
        if (shouldHeartbeat) {
          this.ensureHostHeartbeat(currentConnId);
        } else {
          this.clearHostHeartbeat();
        }
      },
      (error) => {
        if (this.connectionId !== currentConnId) return;
        this.callbacks.onConnectionChange('reconnecting');
        console.error('Firestore liveRoom listener error:', error);
      },
    );
  }

  public disconnect(): void {
    this.connectionId += 1;
    this.unsub?.();
    this.unsub = null;
    this.networkCleanup?.();
    this.networkCleanup = null;
    this.clearLocalRoundTimeout();
    this.clearHostHeartbeat();
    this.clearPendingVotes();
    this.activeRoomCode = null;
    this.activeUid = null;
    this.bufferedDrafts = {};
    this.bufferedRoundNumber = -1;
    this.inFlightFlushRound = -1;
    this.flushAttemptsByRound.clear();
    this.seenTitleAnnouncementIds.clear();
    this.lastRoomState = null;
    this.callbacks.onAnswerSyncState?.(false);
    this.callbacks.onConnectionChange('disconnected');
  }

  private clearPendingVotes(): void {
    if (this.voteFlushTimer) {
      clearTimeout(this.voteFlushTimer);
      this.voteFlushTimer = null;
    }
    this.pendingVotes = {};
    this.pendingDuplicates = {};
    this.pendingVotesRound = -1;
  }

  private enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
    const run = this.mutationQueue.then(task, task);
    this.mutationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private clearHostHeartbeat(): void {
    if (this.hostHeartbeatTimer) {
      clearInterval(this.hostHeartbeatTimer);
      this.hostHeartbeatTimer = null;
    }
  }

  private ensureHostHeartbeat(expectedConnId: number): void {
    if (this.hostHeartbeatTimer) return;
    this.hostHeartbeatTimer = setInterval(() => {
      if (this.connectionId !== expectedConnId) {
        this.clearHostHeartbeat();
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (Object.keys(this.pendingVotes).length > 0 || Object.keys(this.pendingDuplicates).length > 0) return;
      const latest = this.lastRoomState;
      if (
        !latest ||
        latest.hostId !== this.activeUid ||
        (latest.phase !== 'lobby' && latest.phase !== 'reviewing' && latest.phase !== 'results')
      ) {
        this.clearHostHeartbeat();
        return;
      }
      void this.mutateRoom(
        (state, uid) => {
          if (state.hostId !== uid) return 'NOOP';
          if (state.phase !== 'lobby' && state.phase !== 'reviewing' && state.phase !== 'results') {
            return 'NOOP';
          }
          const host = state.players.find((p) => p.id === uid);
          if (host) {
            host.lastSeenAt = Date.now();
            host.isOnline = true;
          }
        },
        1,
      );
    }, HOST_HEARTBEAT_INTERVAL_MS);
  }

  private clearLocalRoundTimeout(): void {
    if (this.roundTimeoutTimer) {
      clearTimeout(this.roundTimeoutTimer);
      this.roundTimeoutTimer = null;
    }
  }

  private armLocalRoundTimeout(roundNumber: number, endsAt: number, isHost: boolean): void {
    this.clearLocalRoundTimeout();
    const remainingMs = Math.max(0, endsAt - Date.now());
    // Host locks immediately at timeout; guests wait a 4.5s fallback grace to avoid premature lock from skewed phone clocks
    const graceMs = isHost ? 150 : 4500;
    this.roundTimeoutTimer = setTimeout(() => {
      this.roundTimeoutTimer = null;
      const drafts = this.collectDraftsForRound(roundNumber);
      void this.lockRound(roundNumber, 'timeout', drafts);
    }, remainingMs + graceMs);
  }

  private collectDraftsForRound(
    roundNumber: number,
    extraDrafts?: Record<string, string>,
  ): Record<string, string> {
    const code = this.activeRoomCode;
    const stored = code ? loadRoundDrafts(code, roundNumber) : {};
    const mem = this.bufferedRoundNumber === roundNumber ? this.bufferedDrafts : {};
    const merged = mergeDraftMaps(mem, stored);
    return extraDrafts ? mergeDraftMaps(extraDrafts, merged) : merged;
  }

  private hasMissingNonEmptyAnswers(
    state: StoredRoomState,
    uid: string,
    drafts: Record<string, string>,
  ): boolean {
    const round = state.currentRound;
    if (!round) return false;
    for (const cat of state.settings.categories) {
      const localVal = sanitizeAnswerText(drafts[cat.id] ?? '');
      const localNorm = normalizeArabicAnswer(localVal);
      if (!localNorm) continue;
      const remoteEntry = round.answers[makeAnswerKey(uid, cat.id)];
      if (!remoteEntry || remoteEntry.isEmpty || remoteEntry.normalizedText !== localNorm) {
        return true;
      }
    }
    return false;
  }

  private ensureAnswersFlushedForReview(state: StoredRoomState, uid: string): void {
    const round = state.currentRound;
    if (!round || round.status !== 'reviewing' || round.votingClosed) return;

    const effectiveDrafts = this.collectDraftsForRound(round.roundNumber);
    const needsSync = this.hasMissingNonEmptyAnswers(state, uid, effectiveDrafts);

    if (!needsSync) {
      this.submittedRoundNumber = round.roundNumber;
      if (this.inFlightFlushRound !== round.roundNumber) {
        this.callbacks.onAnswerSyncState?.(false);
      }
      return;
    }

    if (this.inFlightFlushRound === round.roundNumber) return;

    const attempts = this.flushAttemptsByRound.get(round.roundNumber) ?? 0;
    if (attempts >= 4) {
      this.callbacks.onAnswerSyncState?.(false);
      return;
    }

    this.flushAttemptsByRound.set(round.roundNumber, attempts + 1);
    void this.flushFinalAnswersOnLock(round.roundNumber, effectiveDrafts);
  }

  private mutateRoom(
    updater: (state: StoredRoomState, uid: string) => void | string | 'NOOP',
    maxRetries = 6,
    options?: { notifyOnFailure?: string },
  ): Promise<boolean> {
    return this.enqueueMutation(() => this.runMutateRoom(updater, maxRetries, options));
  }

  private async runMutateRoom(
    updater: (state: StoredRoomState, uid: string) => void | string | 'NOOP',
    maxRetries = 6,
    options?: { notifyOnFailure?: string },
  ): Promise<boolean> {
    if (!this.activeRoomCode || !this.activeUid) return false;
    const code = this.activeRoomCode;
    const uid = this.activeUid;
    const connId = this.connectionId;
    const ref = doc(db, 'liveRooms', code);

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (this.connectionId !== connId || this.activeRoomCode !== code) return false;
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const docData = snap.data() as LiveRoomDoc;
          const state = parseState(docData);
          if (!state) return;

          const result = updater(state, uid);
          if (result === 'NOOP') return;
          if (typeof result === 'string') {
            throw new Error(`USER_ERR:${result}`);
          }

          const now = Date.now();
          const actor = state.players.find((p) => p.id === uid);
          if (actor) {
            actor.lastSeenAt = now;
            actor.isOnline = true;
          }
          state.updatedAt = now;
          tx.update(ref, {
            phase: state.phase,
            stateJson: JSON.stringify(state),
            updatedAt: serverTimestamp(),
          });
        });
        return true;
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : '';
        if (msg.startsWith('USER_ERR:')) {
          this.callbacks.onError('ACTION_REJECTED', msg.slice('USER_ERR:'.length));
          return false;
        }
        if (attempt < maxRetries && isTransientFirestoreError(error)) {
          const backoffMs = Math.min(2400, 180 * Math.pow(1.6, attempt));
          const jitterMs = Math.floor(Math.random() * 260);
          await sleepMs(backoffMs + jitterMs);
          continue;
        }
        console.error('Firestore room mutation failed:', error);
        if (options?.notifyOnFailure) {
          this.callbacks.onError('NETWORK_RETRY', options.notifyOnFailure);
        }
        return false;
      }
    }
    if (options?.notifyOnFailure) {
      this.callbacks.onError('NETWORK_RETRY', options.notifyOnFailure);
    }
    return false;
  }

  private async flushFinalAnswersOnLock(
    roundNumber: number,
    drafts: Record<string, string>,
  ): Promise<boolean> {
    if (Object.keys(drafts).length === 0) return true;
    this.inFlightFlushRound = roundNumber;
    this.callbacks.onAnswerSyncState?.(true);

    // Brief random stagger (40–220ms) when multiple players lock simultaneously to avoid transaction storms
    await sleepMs(40 + Math.floor(Math.random() * 180));

    try {
      const ok = await this.mutateRoom(
        (state, uid) => {
          const round = state.currentRound;
          if (!round || round.roundNumber !== roundNumber || round.status !== 'reviewing' || round.votingClosed) {
            return 'NOOP';
          }
          const changed = mergePlayerAnswersIntoRound(
            round,
            state.settings.categories,
            uid,
            drafts,
            true,
          );
          return changed ? undefined : 'NOOP';
        },
        7,
      );
      if (ok) {
        this.submittedRoundNumber = roundNumber;
      }
      return ok;
    } finally {
      if (this.inFlightFlushRound === roundNumber) {
        this.inFlightFlushRound = -1;
      }
      this.callbacks.onAnswerSyncState?.(false);
    }
  }

  public async retryFlushAnswers(
    roundNumber: number,
    extraDrafts?: Record<string, string>,
  ): Promise<boolean> {
    const drafts = this.collectDraftsForRound(roundNumber, extraDrafts);
    if (Object.keys(drafts).length === 0) return true;
    this.flushAttemptsByRound.delete(roundNumber);
    return this.flushFinalAnswersOnLock(roundNumber, drafts);
  }

  private async lockRound(
    expectedRoundNumber: number | null,
    reason: RoundEndReason,
    answers: Record<string, string>,
  ): Promise<void> {
    if (!this.activeUid) return;
    const uid = this.activeUid;
    await this.mutateRoom(
      (state) => {
        const round = state.currentRound;
        if (!round || state.phase !== 'playing' || round.status !== 'playing') return 'NOOP';
        if (expectedRoundNumber !== null && round.roundNumber !== expectedRoundNumber) return 'NOOP';

        const mergedAnswers = this.collectDraftsForRound(round.roundNumber, answers);
        mergePlayerAnswersIntoRound(round, state.settings.categories, uid, mergedAnswers, true);
        this.submittedRoundNumber = round.roundNumber;

        round.status = 'reviewing';
        round.votingClosed = false;
        round.lockedAt = Date.now();
        round.endReason = reason;
        round.endedByPlayerId = reason === 'autobus_complete' ? uid : null;
        round.roundPlayerIds = state.players.map((p) => p.id);
        state.phase = 'reviewing';
      },
      6,
    );
  }

  public toggleReady(): void {
    void this.mutateRoom((state, uid) => {
      if (state.phase !== 'lobby') return 'NOOP';
      const player = state.players.find((p) => p.id === uid);
      if (!player) return 'NOOP';
      player.isReady = !player.isReady;
      player.lastSeenAt = Date.now();
    });
  }

  public updateSettings(payload: { totalRounds?: number; categories?: Category[] }): void {
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه تعديل إعدادات الغرفة.';
      if (state.phase !== 'lobby') return 'يمكن تعديل الإعدادات في غرفة الانتظار فقط.';

      if (typeof payload.totalRounds === 'number' && Number.isFinite(payload.totalRounds)) {
        const nextRounds = Math.min(
          MAX_ROUNDS,
          Math.max(MIN_ROUNDS, Math.round(payload.totalRounds)),
        );
        state.settings.totalRounds = nextRounds;
        state.challengeState = createInitialChallengeMatchState(
          nextRounds,
          state.challengeState?.usedQuestionIds ?? [],
        );
      }
      if (Array.isArray(payload.categories)) {
        const validation = validateCategoriesList(payload.categories);
        if (!validation.valid) {
          return validation.error ?? 'تصنيفات غير صالحة.';
        }
        state.settings.categories = validation.sanitized;
      }
    });
  }

  public startRound(): void {
    this.bufferedDrafts = {};
    this.bufferedRoundNumber = -1;
    this.submittedRoundNumber = -1;
    this.inFlightFlushRound = -1;
    this.flushAttemptsByRound.clear();
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه بدء الجولة.';
      if (state.phase !== 'lobby' && state.phase !== 'results') return 'NOOP';

      const nextRoundNumber = state.completedRounds.length + 1;
      if (nextRoundNumber > state.settings.totalRounds) {
        state.phase = 'finished';
        return;
      }

      if (state.challengeState?.activeChallenge) {
        if (state.challengeState.activeChallenge.status === 'active') {
          return 'أكمل اعتماد التحدي المفاجئ الحالي أولًا قبل بدء الجولة التالية.';
        }
        state.challengeState.activeChallenge = null;
      }

      const { letter, nextUsedLetters } = pickNextArabicLetter(state.usedLetters);
      state.usedLetters = nextUsedLetters;

      const now = Date.now();
      const answers: Record<string, AnswerEntry> = {};
      for (const p of state.players) {
        for (const cat of state.settings.categories) {
          const key = makeAnswerKey(p.id, cat.id);
          answers[key] = {
            playerId: p.id,
            categoryId: cat.id,
            rawText: '',
            normalizedText: '',
            isEmpty: true,
            startsWithLetter: false,
            updatedAt: now,
          };
        }
      }

      state.currentRound = {
        roundNumber: nextRoundNumber,
        letter,
        durationSec: state.settings.roundDurationSec,
        status: 'playing',
        votingClosed: false,
        startedAt: now,
        endsAt: now + state.settings.roundDurationSec * 1000 + LETTER_DRAW_DURATION_MS,
        lockedAt: null,
        endedByPlayerId: null,
        endReason: null,
        answers,
        votes: {},
        manualDuplicates: {},
        roundPlayerIds: state.players.map((p) => p.id),
        scoreResult: null,
      };
      state.phase = 'playing';
    }).then((ok) => {
      if (ok && this.activeRoomCode) {
        void logActivityUpdate({
          roomCode: this.activeRoomCode,
          phase: 'playing',
        });
      }
    });
  }

  public nextRound(): void {
    this.startRound();
  }

  public syncAnswers(answers: Record<string, string>, roundNumber?: number): void {
    // Keep drafts buffered locally in memory on every keystroke with zero Firestore writes
    this.bufferedDrafts = { ...answers };
    if (typeof roundNumber === 'number') {
      this.bufferedRoundNumber = roundNumber;
    } else if (this.lastRoomState?.currentRound) {
      this.bufferedRoundNumber = this.lastRoomState.currentRound.roundNumber;
    }
  }

  public triggerAutobusComplete(answers: Record<string, string>): void {
    this.syncAnswers(answers);
    void this.lockRound(null, 'autobus_complete', answers);
  }

  public castVote(answerKey: string, approve: boolean): void {
    if (!approve) {
      this.queuePendingChanges({ [answerKey]: approve }, { [answerKey]: false });
    } else {
      this.queuePendingChanges({ [answerKey]: approve }, {});
    }
  }

  public setDuplicate(answerKey: string, isDuplicate: boolean): void {
    // Marking an answer as duplicate ensures it counts as approved (5 pts) rather than rejected (0 pts)
    this.queuePendingChanges(isDuplicate ? { [answerKey]: true } : {}, {
      [answerKey]: isDuplicate,
    });
  }

  public castBulkVotes(votes: Record<string, boolean>): void {
    if (Object.keys(votes).length === 0) return;
    const clearDups: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(votes)) {
      if (!v) clearDups[k] = false;
    }
    this.queuePendingChanges(votes, clearDups);
  }

  private queuePendingChanges(
    votes: Record<string, boolean>,
    duplicates: Record<string, boolean>,
  ): void {
    const currentRoundNum = this.lastRoomState?.currentRound?.roundNumber ?? -1;
    if (currentRoundNum > 0 && this.pendingVotesRound !== currentRoundNum) {
      this.pendingVotes = {};
      this.pendingDuplicates = {};
      this.pendingVotesRound = currentRoundNum;
    }
    Object.assign(this.pendingVotes, votes);
    Object.assign(this.pendingDuplicates, duplicates);

    if (this.voteFlushTimer) {
      clearTimeout(this.voteFlushTimer);
    }
    // Coalesce rapid host taps within 180ms into ONE single atomic Firestore transaction (prevents write contention!)
    this.voteFlushTimer = setTimeout(() => {
      this.voteFlushTimer = null;
      void this.flushPendingVotes();
    }, 180);
  }

  private async flushPendingVotes(): Promise<boolean> {
    if (this.voteFlushTimer) {
      clearTimeout(this.voteFlushTimer);
      this.voteFlushTimer = null;
    }
    const batch = { ...this.pendingVotes };
    const dupBatch = { ...this.pendingDuplicates };
    const entries = Object.entries(batch);
    const dupEntries = Object.entries(dupBatch);
    if (entries.length === 0 && dupEntries.length === 0) return true;
    const batchRound = this.pendingVotesRound;
    // Clear only keys that match the snapshot we are about to send (new taps during flight remain queued)
    for (const [k, v] of entries) {
      if (this.pendingVotes[k] === v) {
        delete this.pendingVotes[k];
      }
    }
    for (const [k, v] of dupEntries) {
      if (this.pendingDuplicates[k] === v) {
        delete this.pendingDuplicates[k];
      }
    }

    const ok = await this.mutateRoom(
      (state, uid) => {
        const round = state.currentRound;
        if (!round || state.phase !== 'reviewing' || round.status !== 'reviewing') {
          return 'NOOP';
        }
        if (batchRound > 0 && round.roundNumber !== batchRound) {
          return 'NOOP';
        }
        if (state.hostId !== uid) {
          return 'فقط مضيف الغرفة يمكنه اعتماد أو رفض الإجابات.';
        }
        let changed = false;
        for (const [answerKey, approve] of entries) {
          const validation = validateVoteAttempt({
            round,
            voterId: uid,
            answerKey,
            hostId: state.hostId,
          });
          if (!validation.allowed) continue;
          if (!round.votes[answerKey]) {
            round.votes[answerKey] = {};
          }
          if (round.votes[answerKey][uid] !== approve) {
            round.votes[answerKey][uid] = approve;
            changed = true;
          }
        }
        for (const [answerKey, isDup] of dupEntries) {
          const validation = validateVoteAttempt({
            round,
            voterId: uid,
            answerKey,
            hostId: state.hostId,
          });
          if (!validation.allowed) continue;
          if (!round.manualDuplicates) {
            round.manualDuplicates = {};
          }
          if (isDup) {
            if (!round.manualDuplicates[answerKey]) {
              round.manualDuplicates[answerKey] = true;
              changed = true;
            }
          } else if (round.manualDuplicates[answerKey]) {
            delete round.manualDuplicates[answerKey];
            changed = true;
          }
        }
        return changed ? undefined : 'NOOP';
      },
      7,
      {
        notifyOnFailure: 'تعذر حفظ قرار المراجعة بسبب ضعف الشبكة — سيتم إعادة المحاولة تلقائيًا أو اضغط مجددًا.',
      },
    );

    if (!ok) {
      // Restore un-committed votes unless superseded by newer taps
      for (const [k, v] of entries) {
        if (!(k in this.pendingVotes)) {
          this.pendingVotes[k] = v;
        }
      }
      for (const [k, v] of dupEntries) {
        if (!(k in this.pendingDuplicates)) {
          this.pendingDuplicates[k] = v;
        }
      }
    }
    return ok;
  }

  public async claimHost(): Promise<boolean> {
    if (!this.activeRoomCode || !this.activeUid) return false;
    const code = this.activeRoomCode;
    const uid = this.activeUid;
    const ref = doc(db, 'liveRooms', code);
    try {
      let claimed = false;
      let claimedHostName = '';
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const docData = snap.data() as LiveRoomDoc;
        if (!docData.memberUids.includes(uid)) return;
        if (docData.hostUid === uid) return;
        if (
          docData.phase !== 'lobby' &&
          docData.phase !== 'reviewing' &&
          docData.phase !== 'results'
        ) {
          throw new Error('USER_ERR:لا يمكن تغيير المضيف أثناء الجولة الجارية.');
        }

        const state = parseState(docData);
        if (!state) return;

        const now = Date.now();
        state.hostId = uid;
        for (const p of state.players) {
          p.isHost = p.id === uid;
          if (p.id === uid) {
            p.isReady = true;
            p.isOnline = true;
            p.lastSeenAt = now;
            claimedHostName = p.name;
          }
        }
        state.updatedAt = now;

        tx.update(ref, {
          hostUid: uid,
          stateJson: JSON.stringify(state),
          updatedAt: serverTimestamp(),
        });
        claimed = true;
      });
      if (claimed) {
        void logActivityUpdate({
          roomCode: code,
          hostUid: uid,
          hostName: claimedHostName || undefined,
        });
      }
      return claimed;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.startsWith('USER_ERR:')) {
        this.callbacks.onError('ACTION_REJECTED', msg.slice('USER_ERR:'.length));
        return false;
      }
      const errCode =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code ?? '').toLowerCase()
          : '';
      if (errCode === 'permission-denied') {
        this.callbacks.onError(
          'ACTION_REJECTED',
          'المضيف الحالي لا يزال نشطًا — انتظر دقيقة في حال انقطاعه ثم حاول مجددًا.',
        );
        return false;
      }
      this.callbacks.onError('ACTION_REJECTED', 'تعذر تولي الاستضافة الآن، حاول مجددًا.');
      return false;
    }
  }

  public async finalizeVoting(): Promise<boolean> {
    if (this.voteFlushTimer) {
      clearTimeout(this.voteFlushTimer);
      this.voteFlushTimer = null;
    }
    // Atomically apply any queued/unflushed votes AND manual duplicate flags AND score the round in ONE single Firestore transaction!
    const queuedVotes = { ...this.pendingVotes };
    const queuedDups = { ...this.pendingDuplicates };
    const queuedEntries = Object.entries(queuedVotes);
    const queuedDupEntries = Object.entries(queuedDups);
    this.pendingVotes = {};
    this.pendingDuplicates = {};

    let finalizedPhase: PublicRoomState['phase'] | undefined;
    let finalizedRounds: number | undefined;
    const ok = await this.mutateRoom(
      (state, uid) => {
        if (state.hostId !== uid) return 'المضيف فقط يمكنه اعتماد الإجابات واحتساب النقاط.';
        const round = state.currentRound;
        if (!round || state.phase !== 'reviewing' || round.status !== 'reviewing') return 'NOOP';

        for (const [answerKey, approve] of queuedEntries) {
          const validation = validateVoteAttempt({
            round,
            voterId: uid,
            answerKey,
            hostId: state.hostId,
          });
          if (!validation.allowed) continue;
          if (!round.votes[answerKey]) {
            round.votes[answerKey] = {};
          }
          round.votes[answerKey][uid] = approve;
        }

        for (const [answerKey, isDup] of queuedDupEntries) {
          const validation = validateVoteAttempt({
            round,
            voterId: uid,
            answerKey,
            hostId: state.hostId,
          });
          if (!validation.allowed) continue;
          if (!round.manualDuplicates) {
            round.manualDuplicates = {};
          }
          if (isDup) {
            round.manualDuplicates[answerKey] = true;
          } else {
            delete round.manualDuplicates[answerKey];
          }
        }

        finalizeRoundScoreInPlace(state);
        finalizedPhase = state.phase;
        finalizedRounds = state.completedRounds.length;
      },
      7,
      {
        notifyOnFailure: 'تعذر اعتماد النتائج بسبب انقطاع مؤقت في الشبكة — اضغط الزر مجددًا.',
      },
    );

    if (ok && this.activeRoomCode && finalizedPhase) {
      void logActivityUpdate({
        roomCode: this.activeRoomCode,
        phase: finalizedPhase,
        roundsPlayed: finalizedRounds,
      });
    }

    if (!ok) {
      for (const [k, v] of queuedEntries) {
        if (!(k in this.pendingVotes)) {
          this.pendingVotes[k] = v;
        }
      }
      for (const [k, v] of queuedDupEntries) {
        if (!(k in this.pendingDuplicates)) {
          this.pendingDuplicates[k] = v;
        }
      }
    }
    return ok;
  }

  public playAgain(): void {
    this.bufferedDrafts = {};
    this.bufferedRoundNumber = -1;
    this.submittedRoundNumber = -1;
    this.inFlightFlushRound = -1;
    this.flushAttemptsByRound.clear();
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه إعادة اللعب.';
      state.phase = 'lobby';
      state.currentRound = null;
      state.completedRounds = [];
      state.matchNumber = (state.matchNumber ?? 1) + 1;
      state.titleAnnouncements = [];
      const currentUsed = sanitizeUsedLetters(state.usedLetters);
      state.usedLetters =
        currentUsed.length >= PLAYABLE_ARABIC_LETTERS.length
          ? currentUsed.slice(-1)
          : currentUsed;
      state.challengeState = createInitialChallengeMatchState(
        state.settings.totalRounds,
        state.challengeState?.usedQuestionIds ?? [],
      );
      for (const p of state.players) {
        p.totalScore = 0;
        p.isReady = p.id === state.hostId;
      }
    });
  }

  public syncMyTitleBadge(
    badge: PlayerTitleBadge | null,
    announcements?: TitleUnlockAnnouncement[],
  ): void {
    void this.mutateRoom((state, uid) => {
      let changed = false;
      const player = state.players.find((p) => p.id === uid);
      if (player) {
        const nextBadge = badge ?? undefined;
        if (JSON.stringify(player.titleBadge ?? null) !== JSON.stringify(nextBadge ?? null)) {
          player.titleBadge = nextBadge;
          changed = true;
        }
      }
      if (announcements && announcements.length > 0) {
        const existing = state.titleAnnouncements ?? [];
        const existingIds = new Set(existing.map((a) => a.eventId));
        const merged = [...existing];
        for (const ann of announcements) {
          if (!ann || typeof ann.eventId !== 'string' || existingIds.has(ann.eventId)) continue;
          existingIds.add(ann.eventId);
          merged.push(ann);
          changed = true;
        }
        if (changed) {
          state.titleAnnouncements = merged.slice(-10);
        }
      }
      return changed ? undefined : 'NOOP';
    });
  }

  public submitChallengeAnswer(rawAnswer: string): void {
    void this.mutateRoom(
      (state, uid) => {
        const active = state.challengeState?.activeChallenge;
        if (!active || active.status !== 'active') {
          return 'لا يوجد تحدٍ نشط حاليًا.';
        }
        const player = state.players.find((p) => p.id === uid);
        if (!player) return 'NOOP';
        const result = applyChallengeSubmission({
          active,
          player,
          rawAnswer,
          nowMs: Date.now(),
        });
        if (!result.ok) return result.error;
      },
      7,
      {
        notifyOnFailure: 'تعذر إرسال إجابتك في التحدي بسبب ضعف الشبكة، حاول مجددًا.',
      },
    );
  }

  public reviewChallengeSubmission(targetPlayerId: string, approve: boolean): void {
    void this.mutateRoom(
      (state, uid) => {
        if (!state.challengeState) return 'NOOP';
        const result = applyHostChallengeDecision({
          challengeState: state.challengeState,
          players: state.players,
          hostId: state.hostId,
          actorId: uid,
          targetPlayerId,
          approve,
          nowMs: Date.now(),
        });
        if (!result.ok) return result.error;
      },
      7,
      {
        notifyOnFailure: 'تعذر حفظ قرار التحدي، حاول مجددًا.',
      },
    );
  }

  public closeChallengeNoWinner(): void {
    void this.mutateRoom((state, uid) => {
      if (!state.challengeState) return 'NOOP';
      const result = closeChallengeWithoutWinner({
        challengeState: state.challengeState,
        hostId: state.hostId,
        actorId: uid,
        nowMs: Date.now(),
      });
      if (!result.ok) return result.error;
    }, 7);
  }

  public dismissChallenge(): void {
    void this.mutateRoom((state, uid) => {
      const result = dismissResolvedChallenge({
        challengeState: state.challengeState,
        hostId: state.hostId,
        actorId: uid,
      });
      if (!result.ok) return result.error;
    }, 7);
  }

  public leaveRoom(): Promise<void> {
    if (!this.activeRoomCode || !this.activeUid) {
      this.disconnect();
      return Promise.resolve();
    }
    const code = this.activeRoomCode;
    const uid = this.activeUid;
    this.disconnect();
    return leaveFirestoreLiveRoom(code, uid).then(() => undefined);
  }
}

export async function leaveFirestoreLiveRoom(
  roomCode: string,
  uid: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = normalizeCode(roomCode);
  if (code.length < 4) return { ok: false, error: 'رمز الغرفة غير صالح.' };
  const ref = doc(db, 'liveRooms', code);
  try {
    let shouldDelete = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const docData = snap.data() as LiveRoomDoc;
      if (!docData.memberUids.includes(uid)) return;
      const remainingMembers = docData.memberUids.filter((id) => id !== uid);

      if (remainingMembers.length === 0) {
        shouldDelete = true;
        return;
      }

      const state = parseState(docData);
      if (!state) return;

      state.players = state.players.filter((p) => p.id !== uid);
      const nextHostUid = remainingMembers.includes(docData.hostUid)
        ? docData.hostUid
        : remainingMembers[0];
      state.hostId = nextHostUid;
      for (const p of state.players) {
        p.isHost = p.id === nextHostUid;
      }
      state.updatedAt = Date.now();

      tx.update(ref, {
        memberUids: remainingMembers,
        hostUid: nextHostUid,
        phase: state.phase,
        stateJson: JSON.stringify(state),
        updatedAt: serverTimestamp(),
      });
    });

    if (shouldDelete) {
      await logActivityUpdate({ roomCode: code, phase: 'closed' });
      await deleteDoc(ref);
    }
    return { ok: true };
  } catch (error) {
    console.error('Failed to leave liveRoom:', error);
    return { ok: false, error: 'تعذر مغادرة الغرفة، حاول مجددًا.' };
  }
}

export async function listActiveFirestoreRooms(uid: string): Promise<ActiveRoomSummary[]> {
  try {
    const q = query(
      collection(db, 'liveRooms'),
      where('memberUids', 'array-contains', uid),
      limit(15),
    );
    const snap = await getDocs(q);
    const items: ActiveRoomSummary[] = [];
    for (const d of snap.docs) {
      const data = d.data() as LiveRoomDoc;
      const parsed = parseState(data);
      items.push({
        code: data.code || d.id,
        phase: data.phase || parsed?.phase || 'lobby',
        playerCount: Array.isArray(data.memberUids)
          ? data.memberUids.length
          : parsed?.players.length ?? 1,
        isHost: data.hostUid === uid,
        updatedAt: parsed?.updatedAt ?? Date.now(),
        transport: 'firestore',
      });
    }
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    console.error('Failed to list active Firestore liveRooms:', error);
    return [];
  }
}

export async function deleteFirestoreLiveRoom(
  roomCode: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = normalizeCode(roomCode);
  if (code.length < 4) return { ok: false, error: 'رمز الغرفة غير صالح.' };
  try {
    await logActivityUpdate({ roomCode: code, phase: 'closed' });
    await deleteDoc(doc(db, 'liveRooms', code));
    return { ok: true };
  } catch (error) {
    console.error('Failed to delete liveRoom:', error);
    return { ok: false, error: 'فقط مضيف الغرفة يمكنه حذفها وقطع الاتصال عن الجميع.' };
  }
}

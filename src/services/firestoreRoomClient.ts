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
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  doesAnswerStartWithLetter,
  normalizeArabicAnswer,
  pickRandomArabicLetter,
  sanitizeAnswerText,
} from '../engine/arabic.ts';
import { cloneDefaultCategories, validateCategoriesList } from '../engine/categories.ts';
import { scoreRound } from '../engine/scoring.ts';
import type {
  AnswerEntry,
  AvatarId,
  Category,
  Player,
  PublicRoomState,
  RoundEndReason,
  RoundState,
} from '../engine/types.ts';
import {
  DEFAULT_SCORING_RULES,
  makeAnswerKey,
  validateVoteAttempt,
} from '../engine/voting.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type { ConnectionState } from './realtimeClient.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FIXED_ROUND_DURATION_SEC = 200;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 10;
const MAX_PLAYERS_PER_ROOM = 16;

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
): void {
  const now = Date.now();
  for (const cat of categories) {
    if (!(cat.id in answersByCategory)) continue;
    const rawText = sanitizeAnswerText(answersByCategory[cat.id] ?? '');
    const normalizedText = normalizeArabicAnswer(rawText);
    const key = makeAnswerKey(playerId, cat.id);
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
  }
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

  state.phase =
    round.roundNumber >= state.settings.totalRounds ? 'finished' : 'results';
  state.updatedAt = Date.now();
}

export class FirestoreRoomClient {
  private callbacks: FirestoreRoomCallbacks;
  private unsub: Unsubscribe | null = null;
  private activeRoomCode: string | null = null;
  private activeUid: string | null = null;
  private connectionId = 0;
  private bufferedDrafts: Record<string, string> = {};
  private submittedRoundNumber = -1;
  private notifiedLockedRound = -1;
  private roundTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(callbacks: FirestoreRoomCallbacks) {
    this.callbacks = callbacks;
  }

  public async createRoom(params: {
    uid: string;
    playerName: string;
    avatarId: AvatarId;
    totalRounds?: number;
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
    };

    const state: StoredRoomState = {
      code,
      phase: 'lobby',
      hostId: params.uid,
      createdAt: now,
      updatedAt: now,
      usedLetters: [],
      settings: {
        totalRounds,
        roundDurationSec: FIXED_ROUND_DURATION_SEC,
        categories: cloneDefaultCategories(),
        scoringRules: { ...DEFAULT_SCORING_RULES },
      },
      players: [hostPlayer],
      currentRound: null,
      completedRounds: [],
    };

    const path = `liveRooms/${code}`;
    try {
      await setDoc(doc(db, 'liveRooms', code), {
        code,
        hostUid: params.uid,
        memberUids: [params.uid],
        phase: 'lobby',
        stateJson: JSON.stringify(state),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
    this.submittedRoundNumber = -1;
    this.notifiedLockedRound = -1;
    this.callbacks.onConnectionChange('connecting');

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

        this.callbacks.onConnectionChange('connected');
        const publicRoom = toPublicState(state);
        this.callbacks.onRoomState(publicRoom, 0);

        // Manage local round timeout trigger during active playing phase
        if (state.phase === 'playing' && state.currentRound?.status === 'playing') {
          this.armLocalRoundTimeout(state.currentRound.roundNumber, state.currentRound.endsAt);
        } else {
          this.clearLocalRoundTimeout();
        }

        // Notify once when round locks & flush this player's buffered answers into Firestore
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

          if (
            this.submittedRoundNumber !== round.roundNumber &&
            Object.keys(this.bufferedDrafts).length > 0
          ) {
            this.submittedRoundNumber = round.roundNumber;
            const draftsCopy = { ...this.bufferedDrafts };
            void this.flushFinalAnswersOnLock(round.roundNumber, draftsCopy);
          }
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
    this.clearLocalRoundTimeout();
    this.activeRoomCode = null;
    this.activeUid = null;
    this.bufferedDrafts = {};
    this.callbacks.onConnectionChange('disconnected');
  }

  private clearLocalRoundTimeout(): void {
    if (this.roundTimeoutTimer) {
      clearTimeout(this.roundTimeoutTimer);
      this.roundTimeoutTimer = null;
    }
  }

  private armLocalRoundTimeout(roundNumber: number, endsAt: number): void {
    this.clearLocalRoundTimeout();
    const remainingMs = Math.max(0, endsAt - Date.now());
    this.roundTimeoutTimer = setTimeout(() => {
      this.roundTimeoutTimer = null;
      void this.lockRound(roundNumber, 'timeout', this.bufferedDrafts);
    }, remainingMs + 150);
  }

  private async mutateRoom(
    updater: (state: StoredRoomState, uid: string) => void | string,
  ): Promise<void> {
    if (!this.activeRoomCode || !this.activeUid) return;
    const code = this.activeRoomCode;
    const uid = this.activeUid;
    const ref = doc(db, 'liveRooms', code);

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const docData = snap.data() as LiveRoomDoc;
        const state = parseState(docData);
        if (!state) return;

        const errMsg = updater(state, uid);
        if (typeof errMsg === 'string') {
          throw new Error(`USER_ERR:${errMsg}`);
        }

        state.updatedAt = Date.now();
        tx.update(ref, {
          phase: state.phase,
          stateJson: JSON.stringify(state),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.startsWith('USER_ERR:')) {
        this.callbacks.onError('ACTION_REJECTED', msg.slice('USER_ERR:'.length));
        return;
      }
      console.error('Firestore room mutation failed:', error);
    }
  }

  private async flushFinalAnswersOnLock(
    roundNumber: number,
    drafts: Record<string, string>,
  ): Promise<void> {
    await this.mutateRoom((state, uid) => {
      const round = state.currentRound;
      if (!round || round.roundNumber !== roundNumber || round.status !== 'reviewing') return;
      mergePlayerAnswersIntoRound(round, state.settings.categories, uid, drafts);
    });
  }

  private async lockRound(
    expectedRoundNumber: number | null,
    reason: RoundEndReason,
    answers: Record<string, string>,
  ): Promise<void> {
    if (!this.activeUid) return;
    const uid = this.activeUid;
    await this.mutateRoom((state) => {
      const round = state.currentRound;
      if (!round || state.phase !== 'playing' || round.status !== 'playing') return;
      if (expectedRoundNumber !== null && round.roundNumber !== expectedRoundNumber) return;

      mergePlayerAnswersIntoRound(round, state.settings.categories, uid, answers);
      this.submittedRoundNumber = round.roundNumber;

      round.status = 'reviewing';
      round.votingClosed = false;
      round.lockedAt = Date.now();
      round.endReason = reason;
      round.endedByPlayerId = reason === 'autobus_complete' ? uid : null;
      round.roundPlayerIds = state.players.map((p) => p.id);
      state.phase = 'reviewing';
    });
  }

  public toggleReady(): void {
    void this.mutateRoom((state, uid) => {
      if (state.phase !== 'lobby') return;
      const player = state.players.find((p) => p.id === uid);
      if (!player) return;
      player.isReady = !player.isReady;
      player.lastSeenAt = Date.now();
    });
  }

  public updateSettings(payload: { totalRounds?: number; categories?: Category[] }): void {
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه تعديل إعدادات الغرفة.';
      if (state.phase !== 'lobby') return 'يمكن تعديل الإعدادات في غرفة الانتظار فقط.';

      if (typeof payload.totalRounds === 'number' && Number.isFinite(payload.totalRounds)) {
        state.settings.totalRounds = Math.min(
          MAX_ROUNDS,
          Math.max(MIN_ROUNDS, Math.round(payload.totalRounds)),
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
    this.submittedRoundNumber = -1;
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه بدء الجولة.';
      if (state.phase !== 'lobby' && state.phase !== 'results') return;

      const nextRoundNumber = state.completedRounds.length + 1;
      if (nextRoundNumber > state.settings.totalRounds) {
        state.phase = 'finished';
        return;
      }

      const letter = pickRandomArabicLetter(state.usedLetters);
      state.usedLetters.push(letter);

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
        endsAt: now + state.settings.roundDurationSec * 1000,
        lockedAt: null,
        endedByPlayerId: null,
        endReason: null,
        answers,
        votes: {},
        roundPlayerIds: state.players.map((p) => p.id),
        scoreResult: null,
      };
      state.phase = 'playing';
    });
  }

  public nextRound(): void {
    this.startRound();
  }

  public syncAnswers(answers: Record<string, string>): void {
    // Keep drafts buffered locally during typing to guarantee zero Firestore writes on keystrokes
    this.bufferedDrafts = { ...answers };
  }

  public triggerAutobusComplete(answers: Record<string, string>): void {
    this.bufferedDrafts = { ...answers };
    void this.lockRound(null, 'autobus_complete', answers);
  }

  public castVote(answerKey: string, approve: boolean): void {
    void this.mutateRoom((state, uid) => {
      const round = state.currentRound;
      if (!round || state.phase !== 'reviewing' || round.status !== 'reviewing') {
        return 'تم إغلاق مراجعة الإجابات لهذه الجولة.';
      }

      const validation = validateVoteAttempt({
        round,
        voterId: uid,
        answerKey,
        hostId: state.hostId,
      });

      if (!validation.allowed) {
        return validation.reason ?? 'فقط مضيف الغرفة يمكنه اعتماد أو رفض الإجابات.';
      }

      if (!round.votes[answerKey]) {
        round.votes[answerKey] = {};
      }
      round.votes[answerKey][uid] = approve;
    });
  }

  public finalizeVoting(): void {
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه اعتماد الإجابات واحتساب النقاط.';
      if (state.phase !== 'reviewing' || state.currentRound?.status !== 'reviewing') return;
      finalizeRoundScoreInPlace(state);
    });
  }

  public playAgain(): void {
    this.bufferedDrafts = {};
    this.submittedRoundNumber = -1;
    void this.mutateRoom((state, uid) => {
      if (state.hostId !== uid) return 'المضيف فقط يمكنه إعادة اللعب.';
      state.phase = 'lobby';
      state.currentRound = null;
      state.completedRounds = [];
      state.usedLetters = [];
      for (const p of state.players) {
        p.totalScore = 0;
        p.isReady = p.id === state.hostId;
      }
    });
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
    await deleteDoc(doc(db, 'liveRooms', code));
    return { ok: true };
  } catch (error) {
    console.error('Failed to delete liveRoom:', error);
    return { ok: false, error: 'فقط مضيف الغرفة يمكنه حذفها وقطع الاتصال عن الجميع.' };
  }
}

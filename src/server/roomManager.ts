import crypto from 'crypto';
import type { WebSocket } from 'ws';
import {
  doesAnswerStartWithLetter,
  normalizeArabicAnswer,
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
  PublicRoomState,
  RoundEndReason,
  RoundState,
  ServerWSMessage,
} from '../engine/types.ts';
import { DEFAULT_SCORING_RULES, makeAnswerKey, validateVoteAttempt } from '../engine/voting.ts';
import {
  loadPersistedDatabase,
  schedulePersistDatabase,
  type PersistedRoomRecord,
} from './store.ts';
import { TitlesStore } from './titlesStore.ts';

export const FIXED_ROUND_DURATION_SEC = 120;
export const LETTER_DRAW_DURATION_MS = 4000;
const HOST_INACTIVE_CLAIM_MS = 60_000;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 10;
const MAX_PLAYERS_PER_ROOM = 16;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const VALID_AVATARS = new Set<AvatarId>([
  'bus_captain',
  'desert_fox',
  'falcon',
  'jasmine',
  'nile_cat',
  'lantern',
  'compass',
  'camel',
]);

interface SocketBinding {
  ws: WebSocket;
  roomCode: string;
  playerId: string;
}

export class RoomManager {
  private rooms = new Map<string, PersistedRoomRecord>();
  private sockets = new Map<WebSocket, SocketBinding>();
  private roomTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private titlesStore: TitlesStore;

  constructor(options?: { titlesStore?: TitlesStore }) {
    this.titlesStore = options?.titlesStore ?? new TitlesStore({ persistEnabled: false });
    const db = loadPersistedDatabase();
    for (const [code, record] of Object.entries(db.rooms)) {
      // Mark players offline on cold server boot until their clients reconnect
      const players = record.state.players.map((p) => {
        const uid = record.uidByPlayerId?.[p.id];
        return {
          ...p,
          isOnline: false,
          ...(uid ? { titleBadge: this.titlesStore.getPublicBadge(uid) } : {}),
        };
      });
      record.state.players = players;
      this.rooms.set(code, record);

      // Re-arm any active round timer if still in progress
      if (record.state.phase === 'playing' && record.state.currentRound?.status === 'playing') {
        const remainingMs = record.state.currentRound.endsAt - Date.now();
        if (remainingMs <= 0) {
          this.lockRoundInternal(code, null, 'timeout');
        } else {
          this.armRoundTimer(code, remainingMs);
        }
      }
    }
  }

  private persist(): void {
    const roomsObj: Record<string, PersistedRoomRecord> = {};
    for (const [code, record] of this.rooms.entries()) {
      roomsObj[code] = record;
    }
    schedulePersistDatabase({
      version: 1,
      rooms: roomsObj,
    });
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private verifyToken(storedHash: string | undefined, providedToken: string): boolean {
    if (!storedHash || !providedToken) return false;
    const providedHash = this.hashToken(providedToken);
    const a = Buffer.from(storedHash, 'hex');
    const b = Buffer.from(providedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
  }

  private sanitizeName(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
  }

  private sanitizeAvatar(raw: unknown): AvatarId {
    if (typeof raw === 'string' && VALID_AVATARS.has(raw as AvatarId)) {
      return raw as AvatarId;
    }
    return 'bus_captain';
  }

  private normalizeCode(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  private toPublicState(record: PersistedRoomRecord): PublicRoomState {
    return {
      ...record.state,
      serverNow: Date.now(),
    };
  }

  private sendToSocket(ws: WebSocket, message: ServerWSMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  private broadcastToRoom(roomCode: string, message: ServerWSMessage): void {
    const payload = JSON.stringify(message);
    for (const binding of this.sockets.values()) {
      if (binding.roomCode === roomCode && binding.ws.readyState === binding.ws.OPEN) {
        binding.ws.send(payload);
      }
    }
  }

  private broadcastRoomState(roomCode: string): void {
    const record = this.rooms.get(roomCode);
    if (!record) return;
    record.state.updatedAt = Date.now();
    this.broadcastToRoom(roomCode, {
      type: 'room:state',
      room: this.toPublicState(record),
    });
  }

  private clearRoundTimer(roomCode: string): void {
    const timer = this.roomTimers.get(roomCode);
    if (timer) {
      clearTimeout(timer);
      this.roomTimers.delete(roomCode);
    }
  }

  private armRoundTimer(roomCode: string, durationMs: number): void {
    this.clearRoundTimer(roomCode);
    const timer = setTimeout(() => {
      this.roomTimers.delete(roomCode);
      this.lockRoundInternal(roomCode, null, 'timeout');
    }, Math.max(0, durationMs));
    this.roomTimers.set(roomCode, timer);
  }

  // ==================== REST API Operations ====================

  public getRoomSummary(rawCode: string): { exists: boolean; canJoin: boolean; phase?: string; playerCount?: number } {
    const code = this.normalizeCode(rawCode);
    const record = this.rooms.get(code);
    if (!record) return { exists: false, canJoin: false };
    const phase = record.state.phase;
    const canJoin = phase === 'lobby' || phase === 'results' || phase === 'finished';
    return {
      exists: true,
      canJoin,
      phase,
      playerCount: record.state.players.length,
    };
  }

  public listActiveRooms(): Array<{
    code: string;
    phase: PublicRoomState['phase'];
    playerCount: number;
    hostId: string;
    updatedAt: number;
  }> {
    return Array.from(this.rooms.values())
      .map((record) => ({
        code: record.state.code,
        phase: record.state.phase,
        playerCount: record.state.players.length,
        hostId: record.state.hostId,
        updatedAt: record.state.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 20);
  }

  public deleteRoom(
    rawCode: string,
    params?: { playerId?: string; sessionToken?: string },
  ): { ok: true } | { ok: false; status: number; error: string } {
    const code = this.normalizeCode(rawCode);
    const record = this.rooms.get(code);
    if (!record) {
      return { ok: false, status: 404, error: 'الغرفة غير موجودة أو تم حذفها بالفعل.' };
    }

    const playerId = typeof params?.playerId === 'string' ? params.playerId : '';
    const sessionToken = typeof params?.sessionToken === 'string' ? params.sessionToken : '';
    const isVerifiedHost =
      playerId === record.state.hostId &&
      this.verifyToken(record.authTokens[playerId], sessionToken);

    if (!isVerifiedHost) {
      return { ok: false, status: 403, error: 'فقط مضيف الغرفة يمكنه حذفها وقطع الاتصال عن الجميع.' };
    }

    this.clearRoundTimer(code);

    // Notify and immediately disconnect EVERY socket in this room
    const disconnectMsg: ServerWSMessage = {
      type: 'error',
      code: 'ROOM_DELETED',
      message: 'تم حذف الغرفة من قِبل المضيف، وتم قطع الاتصال عن جميع اللاعبين.',
    };
    const payload = JSON.stringify(disconnectMsg);
    const socketsToDrop: WebSocket[] = [];
    for (const [ws, binding] of this.sockets.entries()) {
      if (binding.roomCode === code) {
        socketsToDrop.push(ws);
      }
    }
    for (const ws of socketsToDrop) {
      this.sockets.delete(ws);
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(payload);
          ws.close(4000, 'Room deleted');
        } catch {
          // Ignore close errors
        }
      }
    }

    this.rooms.delete(code);
    this.persist();
    return { ok: true };
  }

  public createRoom(params: {
    playerName: string;
    avatarId: AvatarId;
    totalRounds?: number;
    initialUsedLetters?: unknown;
    verifiedUid?: string;
  }):
    | { ok: true; room: PublicRoomState; playerId: string; sessionToken: string }
    | { ok: false; status: number; error: string } {
    const name = this.sanitizeName(params.playerName);
    if (!name) {
      return { ok: false, status: 400, error: 'يرجى إدخال اسمك أولًا.' };
    }

    const avatarId = this.sanitizeAvatar(params.avatarId);
    const totalRounds = Math.min(
      MAX_ROUNDS,
      Math.max(MIN_ROUNDS, Number.isFinite(params.totalRounds) ? Math.round(params.totalRounds!) : 3),
    );

    const code = this.generateRoomCode();
    const playerId = `pl_${crypto.randomBytes(8).toString('hex')}`;
    const sessionToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const titleBadge = this.titlesStore.getPublicBadge(params.verifiedUid);

    const hostPlayer: Player = {
      id: playerId,
      name,
      avatarId,
      isHost: true,
      isOnline: true,
      isReady: true,
      totalScore: 0,
      joinedAt: now,
      lastSeenAt: now,
      titleBadge,
    };

    const record: PersistedRoomRecord = {
      state: {
        code,
        phase: 'lobby',
        hostId: playerId,
        createdAt: now,
        updatedAt: now,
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
      },
      authTokens: {
        [playerId]: this.hashToken(sessionToken),
      },
      matchSequence: 1,
      uidByPlayerId: params.verifiedUid ? { [playerId]: params.verifiedUid } : {},
      processedTitleMatchIds: [],
    };

    this.rooms.set(code, record);
    this.persist();

    return {
      ok: true,
      room: this.toPublicState(record),
      playerId,
      sessionToken,
    };
  }

  public joinRoom(params: {
    code: string;
    playerName: string;
    avatarId: AvatarId;
    verifiedUid?: string;
  }):
    | { ok: true; room: PublicRoomState; playerId: string; sessionToken: string }
    | { ok: false; status: number; error: string } {
    const code = this.normalizeCode(params.code);
    const name = this.sanitizeName(params.playerName);
    if (!code) {
      return { ok: false, status: 400, error: 'أدخل رمز الغرفة بشكل صحيح.' };
    }
    if (!name) {
      return { ok: false, status: 400, error: 'يرجى إدخال اسمك أولًا.' };
    }

    const record = this.rooms.get(code);
    if (!record) {
      return { ok: false, status: 404, error: 'لم يتم العثور على غرفة بهذا الرمز.' };
    }

    // Spec requirement: Prevent joining a round that has already started!
    if (record.state.phase === 'playing' || record.state.phase === 'reviewing') {
      return {
        ok: false,
        status: 409,
        error: 'الجولة بدأت بالفعل — لا يمكن الانضمام الآن حتى تنتهي الجولة الحالية.',
      };
    }

    if (record.state.players.length >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, status: 409, error: 'الغرفة ممتلئة بالفعل.' };
    }

    const avatarId = this.sanitizeAvatar(params.avatarId);
    const playerId = `pl_${crypto.randomBytes(8).toString('hex')}`;
    const sessionToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const titleBadge = this.titlesStore.getPublicBadge(params.verifiedUid);

    const newPlayer: Player = {
      id: playerId,
      name,
      avatarId,
      isHost: false,
      isOnline: true,
      isReady: false,
      totalScore: 0,
      joinedAt: now,
      lastSeenAt: now,
      titleBadge,
    };

    record.state.players.push(newPlayer);
    record.authTokens[playerId] = this.hashToken(sessionToken);
    if (params.verifiedUid) {
      if (!record.uidByPlayerId) record.uidByPlayerId = {};
      record.uidByPlayerId[playerId] = params.verifiedUid;
    }
    record.state.updatedAt = now;
    this.persist();
    this.broadcastRoomState(code);

    return {
      ok: true,
      room: this.toPublicState(record),
      playerId,
      sessionToken,
    };
  }

  public reconnectPlayer(params: {
    code: string;
    playerId: string;
    sessionToken: string;
    verifiedUid?: string;
  }):
    | { ok: true; room: PublicRoomState }
    | { ok: false; status: number; error: string } {
    const code = this.normalizeCode(params.code);
    const record = this.rooms.get(code);
    if (!record) {
      return { ok: false, status: 404, error: 'انتهت هذه الغرفة أو لم تعد موجودة.' };
    }

    const player = record.state.players.find((p) => p.id === params.playerId);
    if (!player || !this.verifyToken(record.authTokens[params.playerId], params.sessionToken)) {
      return { ok: false, status: 401, error: 'انتهت صلاحية الجلسة، يمكنك الانضمام مجددًا.' };
    }

    if (params.verifiedUid) {
      if (!record.uidByPlayerId) record.uidByPlayerId = {};
      record.uidByPlayerId[player.id] = params.verifiedUid;
      player.titleBadge = this.titlesStore.getPublicBadge(params.verifiedUid);
    }

    player.isOnline = true;
    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(code);

    return { ok: true, room: this.toPublicState(record) };
  }

  public bindVerifiedUid(params: {
    code: string;
    playerId: string;
    sessionToken: string;
    verifiedUid: string;
  }): { ok: true; room: PublicRoomState } | { ok: false; status: number; error: string } {
    const code = this.normalizeCode(params.code);
    const record = this.rooms.get(code);
    if (!record) {
      return { ok: false, status: 404, error: 'الغرفة غير موجودة.' };
    }
    const player = record.state.players.find((p) => p.id === params.playerId);
    if (!player || !this.verifyToken(record.authTokens[params.playerId], params.sessionToken)) {
      return { ok: false, status: 401, error: 'تعذر التحقق من جلسة اللاعب.' };
    }
    if (!record.uidByPlayerId) record.uidByPlayerId = {};
    record.uidByPlayerId[player.id] = params.verifiedUid;
    player.titleBadge = this.titlesStore.getPublicBadge(params.verifiedUid);
    this.persist();
    this.broadcastRoomState(code);
    return { ok: true, room: this.toPublicState(record) };
  }

  public refreshTitleBadgeForUid(verifiedUid: string): void {
    const badge = this.titlesStore.getPublicBadge(verifiedUid);
    for (const [code, record] of this.rooms.entries()) {
      const uidMap = record.uidByPlayerId;
      if (!uidMap) continue;
      let changed = false;
      for (const player of record.state.players) {
        if (uidMap[player.id] === verifiedUid) {
          player.titleBadge = badge;
          changed = true;
        }
      }
      if (changed) {
        this.persist();
        this.broadcastRoomState(code);
      }
    }
  }

  public getPlayerPublicTitles(rawCode: string, playerId: string) {
    const code = this.normalizeCode(rawCode);
    const record = this.rooms.get(code);
    if (!record) return null;
    const player = record.state.players.find((p) => p.id === playerId);
    if (!player) return null;
    const uid = record.uidByPlayerId?.[playerId];
    return this.titlesStore.getPublicSummary(uid, player.name);
  }

  // ==================== WebSocket Lifecycle ====================

  public subscribeSocket(ws: WebSocket, roomCodeRaw: string, playerId: string, sessionToken: string): void {
    const roomCode = this.normalizeCode(roomCodeRaw);
    const record = this.rooms.get(roomCode);
    if (!record) {
      this.sendToSocket(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'الغرفة غير موجودة.' });
      return;
    }

    const player = record.state.players.find((p) => p.id === playerId);
    if (!player || !this.verifyToken(record.authTokens[playerId], sessionToken)) {
      this.sendToSocket(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'تعذر التحقق من جلسة اللاعب.' });
      return;
    }

    // Rebind socket cleanly
    this.sockets.set(ws, { ws, roomCode, playerId });
    player.isOnline = true;
    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(roomCode);
  }

  public handleDisconnect(ws: WebSocket): void {
    const binding = this.sockets.get(ws);
    if (!binding) return;
    this.sockets.delete(ws);

    const { roomCode, playerId } = binding;
    const record = this.rooms.get(roomCode);
    if (!record) return;

    // Check if player still has another open socket (e.g. duplicate tab)
    let hasOtherSocket = false;
    for (const other of this.sockets.values()) {
      if (other.roomCode === roomCode && other.playerId === playerId && other.ws.readyState === other.ws.OPEN) {
        hasOtherSocket = true;
        break;
      }
    }

    if (!hasOtherSocket) {
      const player = record.state.players.find((p) => p.id === playerId);
      if (player) {
        player.isOnline = false;
        player.lastSeenAt = Date.now();
        this.persist();
        this.broadcastRoomState(roomCode);
      }
    }
  }

  private getBinding(ws: WebSocket): { binding: SocketBinding; record: PersistedRoomRecord; player: Player } | null {
    const binding = this.sockets.get(ws);
    if (!binding) {
      this.sendToSocket(ws, { type: 'error', code: 'UNAUTHENTICATED', message: 'الجلسة غير متصلة بالغرفة.' });
      return null;
    }
    const record = this.rooms.get(binding.roomCode);
    if (!record) {
      this.sendToSocket(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'الغرفة لم تعد موجودة.' });
      return null;
    }
    const player = record.state.players.find((p) => p.id === binding.playerId);
    if (!player) {
      this.sendToSocket(ws, { type: 'error', code: 'PLAYER_NOT_FOUND', message: 'اللاعب غير موجود في الغرفة.' });
      return null;
    }
    return { binding, record, player };
  }

  // ==================== Player & Room Actions ====================

  public handleToggleReady(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    if (record.state.phase !== 'lobby') return;

    player.isReady = !player.isReady;
    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleUpdateProfile(ws: WebSocket, rawName: string, rawAvatar: AvatarId): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, player } = ctx;
    const name = this.sanitizeName(rawName);
    if (!name) {
      this.sendToSocket(ws, { type: 'error', code: 'INVALID_NAME', message: 'لا يمكن ترك الاسم فارغًا.' });
      return;
    }
    player.name = name;
    player.avatarId = this.sanitizeAvatar(rawAvatar);
    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleUpdateSettings(ws: WebSocket, payload: { totalRounds?: number; categories?: Category[] }): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;

    // Strict server-side host authorization
    if (record.state.hostId !== player.id) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'HOST_ONLY',
        message: 'فقط مضيف الغرفة يمكنه تعديل الإعدادات.',
      });
      return;
    }

    if (record.state.phase !== 'lobby') {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_PHASE',
        message: 'لا يمكن تعديل إعدادات الغرفة بعد بدء اللعبة.',
      });
      return;
    }

    if (typeof payload.totalRounds === 'number' && Number.isFinite(payload.totalRounds)) {
      const nextRounds = Math.min(
        MAX_ROUNDS,
        Math.max(MIN_ROUNDS, Math.round(payload.totalRounds)),
      );
      record.state.settings.totalRounds = nextRounds;
      record.state.challengeState = createInitialChallengeMatchState(
        nextRounds,
        record.state.challengeState?.usedQuestionIds ?? [],
      );
    }

    if (payload.categories !== undefined) {
      const check = validateCategoriesList(payload.categories);
      if (!check.valid) {
        this.sendToSocket(ws, {
          type: 'error',
          code: 'INVALID_CATEGORIES',
          message: check.error ?? 'التصنيفات غير صالحة.',
        });
        return;
      }
      record.state.settings.categories = check.sanitized;
    }

    // Round duration is fixed at 120 seconds per specification
    record.state.settings.roundDurationSec = FIXED_ROUND_DURATION_SEC;
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleLeaveRoom(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const { roomCode } = binding;

    record.state.players = record.state.players.filter((p) => p.id !== player.id);
    delete record.authTokens[player.id];
    this.sockets.delete(ws);
    this.sendToSocket(ws, { type: 'room:left' });

    if (record.state.players.length === 0) {
      this.clearRoundTimer(roomCode);
      this.rooms.delete(roomCode);
      this.persist();
      return;
    }

    // Transfer host role seamlessly if host left
    if (record.state.hostId === player.id) {
      const nextHost = record.state.players.find((p) => p.isOnline) ?? record.state.players[0];
      nextHost.isHost = true;
      nextHost.isReady = true;
      record.state.hostId = nextHost.id;
    }

    this.persist();
    this.broadcastRoomState(roomCode);
  }

  // ==================== Round Lifecycle (Server-Authoritative) ====================

  public handleStartRound(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const { roomCode } = binding;

    if (record.state.hostId !== player.id) {
      this.sendToSocket(ws, { type: 'error', code: 'HOST_ONLY', message: 'فقط المضيف يمكنه بدء الجولة.' });
      return;
    }

    if (record.state.phase !== 'lobby' && record.state.phase !== 'results') {
      this.sendToSocket(ws, { type: 'error', code: 'INVALID_PHASE', message: 'لا يمكن بدء جولة جديدة الآن.' });
      return;
    }

    if (record.state.completedRounds.length >= record.state.settings.totalRounds) {
      this.sendToSocket(ws, { type: 'error', code: 'MATCH_FINISHED', message: 'اكتملت جميع الجولات بالفعل.' });
      return;
    }

    if (record.state.challengeState?.activeChallenge) {
      if (record.state.challengeState.activeChallenge.status === 'active') {
        this.sendToSocket(ws, {
          type: 'error',
          code: 'CHALLENGE_ACTIVE',
          message: 'أكمل اعتماد التحدي المفاجئ الحالي أولًا قبل بدء الجولة التالية.',
        });
        return;
      }
      record.state.challengeState.activeChallenge = null;
    }

    const roundNumber = record.state.completedRounds.length + 1;
    const { letter, nextUsedLetters } = pickNextArabicLetter(record.state.usedLetters);
    record.state.usedLetters = nextUsedLetters;

    const startedAt = Date.now();
    const durationSec = FIXED_ROUND_DURATION_SEC;
    const endsAt = startedAt + durationSec * 1000 + LETTER_DRAW_DURATION_MS;

    const roundPlayerIds = record.state.players.map((p) => p.id);
    const answers: Record<string, AnswerEntry> = {};

    for (const pid of roundPlayerIds) {
      for (const cat of record.state.settings.categories) {
        const key = makeAnswerKey(pid, cat.id);
        answers[key] = {
          playerId: pid,
          categoryId: cat.id,
          rawText: '',
          normalizedText: '',
          isEmpty: true,
          startsWithLetter: false,
          updatedAt: startedAt,
        };
      }
    }

    const newRound: RoundState = {
      roundNumber,
      letter,
      durationSec,
      startedAt,
      endsAt,
      lockedAt: null,
      endedByPlayerId: null,
      endReason: null,
      status: 'playing',
      votingClosed: false,
      answers,
      votes: {},
      manualDuplicates: {},
      roundPlayerIds,
      scoreResult: null,
    };

    record.state.currentRound = newRound;
    record.state.phase = 'playing';
    this.armRoundTimer(roomCode, durationSec * 1000 + LETTER_DRAW_DURATION_MS);
    this.persist();
    this.broadcastRoomState(roomCode);
  }

  private applyPlayerAnswers(
    record: PersistedRoomRecord,
    playerId: string,
    rawAnswers: Record<string, string>,
    options?: { lateGraceMerge?: boolean },
  ): boolean {
    const round = record.state.currentRound;
    if (!round) return false;
    if (!round.roundPlayerIds.includes(playerId)) return false;
    if (!rawAnswers || typeof rawAnswers !== 'object') return false;

    const lateGraceMerge = Boolean(options?.lateGraceMerge);
    if (!lateGraceMerge && round.status !== 'playing') return false;
    if (lateGraceMerge && (round.status !== 'reviewing' || round.votingClosed)) return false;

    const validCategoryIds = new Set(record.state.settings.categories.map((c) => c.id));
    const now = Date.now();
    let changed = false;

    for (const [categoryId, value] of Object.entries(rawAnswers)) {
      if (!validCategoryIds.has(categoryId)) continue;
      const key = makeAnswerKey(playerId, categoryId);
      const existing = round.answers[key];
      const rawText = sanitizeAnswerText(value, 60);
      const normalizedText = normalizeArabicAnswer(rawText);

      if (lateGraceMerge) {
        // Never overwrite an answer the host has already voted on or erase a non-empty answer with empty text
        if (round.votes[key] && Object.keys(round.votes[key]).length > 0) continue;
        if (!normalizedText) continue;
        if (existing && !existing.isEmpty && existing.normalizedText === normalizedText) continue;
      }

      if (
        existing &&
        existing.rawText === rawText &&
        existing.normalizedText === normalizedText &&
        existing.isEmpty === (normalizedText.length === 0)
      ) {
        continue;
      }

      round.answers[key] = {
        playerId,
        categoryId,
        rawText,
        normalizedText,
        isEmpty: normalizedText.length === 0,
        startsWithLetter: doesAnswerStartWithLetter(rawText, round.letter),
        updatedAt: now,
      };
      changed = true;
    }
    return changed;
  }

  public handleSyncAnswers(ws: WebSocket, rawAnswers: Record<string, string>): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const round = record.state.currentRound;
    if (!round) return;

    const now = Date.now();

    // Normal in-round sync
    if (round.status === 'playing' && now <= round.endsAt + 2000) {
      this.applyPlayerAnswers(record, player.id, rawAnswers);
      this.persist();
      return;
    }

    // Post-lock grace window (6s) so last-second typed answers on flaky/slow mobile networks never vanish
    if (
      round.status === 'reviewing' &&
      !round.votingClosed &&
      round.lockedAt !== null &&
      now <= round.lockedAt + 6000
    ) {
      const changed = this.applyPlayerAnswers(record, player.id, rawAnswers, {
        lateGraceMerge: true,
      });
      if (changed) {
        this.persist();
        this.broadcastRoomState(binding.roomCode);
      }
    }
  }

  /**
   * Atomic server-authoritative round lock:
   * First valid Autobus Complete press (or timer expiration) locks the round ONCE.
   */
  public handleAutobusComplete(ws: WebSocket, finalAnswers: Record<string, string>): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const round = record.state.currentRound;

    if (!round || round.status !== 'playing') {
      // Even if another player beat this click by milliseconds, merge this player's final answers during the grace window
      if (
        round &&
        round.status === 'reviewing' &&
        !round.votingClosed &&
        round.lockedAt !== null &&
        Date.now() <= round.lockedAt + 6000
      ) {
        const changed = this.applyPlayerAnswers(record, player.id, finalAnswers, {
          lateGraceMerge: true,
        });
        if (changed) {
          this.persist();
          this.broadcastRoomState(binding.roomCode);
        }
      }
      return;
    }

    if (!round.roundPlayerIds.includes(player.id)) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'NOT_IN_ROUND',
        message: 'أنت غير مشارك في الجولة الحالية.',
      });
      return;
    }

    // Save triggering player's latest answers synchronously BEFORE locking
    this.applyPlayerAnswers(record, player.id, finalAnswers);

    // Require at least 1 non-empty answer so accidental mis-clicks on empty board don't ruin a round
    const hasAnyAnswer = record.state.settings.categories.some((cat) => {
      const entry = round.answers[makeAnswerKey(player.id, cat.id)];
      return entry && !entry.isEmpty;
    });
    if (!hasAnyAnswer) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'EMPTY_SUBMISSION',
        message: 'اكتب إجابة واحدة على الأقل قبل الضغط على أوتوبيس كومبليت!',
      });
      return;
    }

    this.lockRoundInternal(binding.roomCode, player.id, 'autobus_complete');
  }

  private lockRoundInternal(roomCode: string, endedByPlayerId: string | null, reason: RoundEndReason): void {
    const record = this.rooms.get(roomCode);
    if (!record) return;
    const round = record.state.currentRound;

    // Atomic guard: execute strictly once
    if (!round || round.status !== 'playing') return;

    this.clearRoundTimer(roomCode);
    round.status = 'reviewing';
    round.lockedAt = Date.now();
    round.endedByPlayerId = endedByPlayerId;
    round.endReason = reason;
    round.votingClosed = false;
    record.state.phase = 'reviewing';

    const endedByName = endedByPlayerId
      ? (record.state.players.find((p) => p.id === endedByPlayerId)?.name ?? null)
      : null;

    this.broadcastToRoom(roomCode, {
      type: 'round:locked',
      endedByPlayerId,
      endedByName,
      reason,
    });

    this.persist();
    this.broadcastRoomState(roomCode);
  }

  // ==================== Voting & Atomic Scoring ====================

  public handleCastVote(ws: WebSocket, answerKey: string, approve: boolean): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const round = record.state.currentRound;

    if (!round) return;

    const validation = validateVoteAttempt({
      round,
      voterId: player.id,
      answerKey,
      hostId: record.state.hostId,
    });

    if (!validation.allowed) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'VOTE_REJECTED',
        message: validation.reason ?? 'فقط مضيف الغرفة يمكنه اعتماد أو رفض الإجابات.',
      });
      return;
    }

    if (!round.votes[answerKey]) {
      round.votes[answerKey] = {};
    }
    const nextApprove = Boolean(approve);
    round.votes[answerKey][player.id] = nextApprove;
    if (!nextApprove && round.manualDuplicates?.[answerKey]) {
      delete round.manualDuplicates[answerKey];
    }

    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleSetDuplicate(ws: WebSocket, answerKey: string, isDuplicate: boolean): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const round = record.state.currentRound;

    if (!round) return;

    const validation = validateVoteAttempt({
      round,
      voterId: player.id,
      answerKey,
      hostId: record.state.hostId,
    });

    if (!validation.allowed) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'VOTE_REJECTED',
        message: validation.reason ?? 'فقط مضيف الغرفة يمكنه تحديد الإجابات المكررة.',
      });
      return;
    }

    if (!round.manualDuplicates) {
      round.manualDuplicates = {};
    }
    const nextDup = Boolean(isDuplicate);
    if (nextDup) {
      round.manualDuplicates[answerKey] = true;
      // Marking an answer as duplicate ensures it counts as approved (5 pts) rather than rejected (0 pts)
      if (!round.votes[answerKey]) {
        round.votes[answerKey] = {};
      }
      round.votes[answerKey][player.id] = true;
    } else {
      delete round.manualDuplicates[answerKey];
    }

    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleCastBulkVotes(ws: WebSocket, votesMap: Record<string, boolean>): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const round = record.state.currentRound;

    if (!round || round.status !== 'reviewing' || round.votingClosed) return;
    if (record.state.hostId !== player.id) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'VOTE_REJECTED',
        message: 'فقط مضيف الغرفة يمكنه اعتماد أو رفض الإجابات.',
      });
      return;
    }
    if (!votesMap || typeof votesMap !== 'object') return;

    let changed = false;
    for (const [answerKey, approve] of Object.entries(votesMap)) {
      const validation = validateVoteAttempt({
        round,
        voterId: player.id,
        answerKey,
        hostId: record.state.hostId,
      });
      if (!validation.allowed) continue;
      if (!round.votes[answerKey]) {
        round.votes[answerKey] = {};
      }
      const nextVal = Boolean(approve);
      if (round.votes[answerKey][player.id] !== nextVal) {
        round.votes[answerKey][player.id] = nextVal;
        changed = true;
      }
      if (!nextVal && round.manualDuplicates?.[answerKey]) {
        delete round.manualDuplicates[answerKey];
        changed = true;
      }
    }

    if (changed) {
      player.lastSeenAt = Date.now();
      this.persist();
      this.broadcastRoomState(binding.roomCode);
    }
  }

  public handleClaimHost(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;

    if (record.state.hostId === player.id) return;
    if (!['lobby', 'reviewing', 'results'].includes(record.state.phase)) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_PHASE',
        message: 'يمكن تولي الاستضافة في غرفة الانتظار أو المراجعة أو النتائج فقط.',
      });
      return;
    }

    const currentHost = record.state.players.find((p) => p.id === record.state.hostId);
    const now = Date.now();
    const hostAwayMs = currentHost ? now - currentHost.lastSeenAt : HOST_INACTIVE_CLAIM_MS;
    const hostDisconnected = !currentHost || !currentHost.isOnline;

    if (!hostDisconnected && hostAwayMs < HOST_INACTIVE_CLAIM_MS) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'HOST_STILL_ACTIVE',
        message: 'المضيف الحالي ما زال متصلًا ونشطًا في الغرفة.',
      });
      return;
    }

    record.state.hostId = player.id;
    for (const p of record.state.players) {
      p.isHost = p.id === player.id;
    }
    player.isReady = true;
    player.lastSeenAt = now;

    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleFinalizeVoting(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;

    if (record.state.hostId !== player.id) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'HOST_ONLY',
        message: 'فقط مضيف الغرفة يمكنه اعتماد الإجابات وإنهاء المراجعة.',
      });
      return;
    }

    this.finalizeVotingAndScoreInternal(binding.roomCode);
  }

  private finalizeVotingAndScoreInternal(roomCode: string): void {
    const record = this.rooms.get(roomCode);
    if (!record) return;
    const round = record.state.currentRound;

    // Atomic single-execution guard: never score a round twice
    if (!round || round.status !== 'reviewing' || round.scoreResult !== null) {
      return;
    }

    round.votingClosed = true;
    round.status = 'scored';

    const scoreResult = scoreRound({
      round,
      players: record.state.players,
      rules: record.state.settings.scoringRules,
      hostId: record.state.hostId,
      scoredAt: Date.now(),
    });

    round.scoreResult = scoreResult;

    // Apply round points to each player's totalScore atomically once
    const pointsByPlayer = new Map(scoreResult.playerSummaries.map((s) => [s.playerId, s.roundPoints]));
    for (const p of record.state.players) {
      p.totalScore += pointsByPlayer.get(p.id) ?? 0;
    }

    record.state.completedRounds.push(scoreResult);

    const isFinalRound = record.state.completedRounds.length >= record.state.settings.totalRounds;
    record.state.phase = isFinalRound ? 'finished' : 'results';

    const pendingAnnouncements = [];

    if (isFinalRound) {
      const seq = record.matchSequence ?? 1;
      const matchId = `${record.state.code}_m${seq}_${record.state.createdAt}`;
      if (!record.processedTitleMatchIds) record.processedTitleMatchIds = [];

      if (!record.processedTitleMatchIds.includes(matchId)) {
        record.processedTitleMatchIds.push(matchId);
        const evalOutcome = this.titlesStore.recordCompletedMatch({
          matchId,
          room: record.state,
          uidByPlayerId: record.uidByPlayerId ?? {},
        });
        for (const p of record.state.players) {
          const nextBadge = evalOutcome.updatedBadgesByPlayerId[p.id];
          if (nextBadge) {
            p.titleBadge = nextBadge;
          }
        }
        pendingAnnouncements.push(...evalOutcome.announcements);
      }
    } else {
      record.state.challengeState = ensureChallengeStateForMatch(
        record.state.challengeState,
        record.state.settings.totalRounds,
        round.roundNumber,
      );
      if (
        shouldTriggerChallengeAfterRound(
          record.state.challengeState,
          round.roundNumber,
          record.state.settings.totalRounds,
        )
      ) {
        triggerSurpriseChallengeInPlace({
          challengeState: record.state.challengeState,
          afterRoundNumber: round.roundNumber,
          nowMs: Date.now(),
        });
      }
    }

    this.persist();
    this.broadcastRoomState(roomCode);

    for (const announcement of pendingAnnouncements) {
      this.broadcastToRoom(roomCode, {
        type: 'title:unlocked',
        announcement,
      });
    }
  }

  // ==================== Surprise Challenges ====================

  public handleSubmitChallengeAnswer(ws: WebSocket, rawAnswer: string): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    const active = record.state.challengeState?.activeChallenge;
    if (!active || active.status !== 'active') {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'CHALLENGE_CLOSED',
        message: 'لا يوجد تحدٍ نشط حاليًا.',
      });
      return;
    }

    const result = applyChallengeSubmission({
      active,
      player,
      rawAnswer: typeof rawAnswer === 'string' ? rawAnswer : '',
      nowMs: Date.now(),
    });
    if (!result.ok) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'CHALLENGE_SUBMIT_REJECTED',
        message: result.error,
      });
      return;
    }

    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleReviewChallengeSubmission(
    ws: WebSocket,
    targetPlayerId: string,
    approve: boolean,
  ): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    if (!record.state.challengeState) return;

    const result = applyHostChallengeDecision({
      challengeState: record.state.challengeState,
      players: record.state.players,
      hostId: record.state.hostId,
      actorId: player.id,
      targetPlayerId: typeof targetPlayerId === 'string' ? targetPlayerId : '',
      approve: Boolean(approve),
      nowMs: Date.now(),
    });
    if (!result.ok) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'CHALLENGE_REVIEW_REJECTED',
        message: result.error,
      });
      return;
    }

    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleCloseChallengeNoWinner(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;
    if (!record.state.challengeState) return;

    const result = closeChallengeWithoutWinner({
      challengeState: record.state.challengeState,
      hostId: record.state.hostId,
      actorId: player.id,
      nowMs: Date.now(),
    });
    if (!result.ok) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'CHALLENGE_CLOSE_REJECTED',
        message: result.error,
      });
      return;
    }

    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handleDismissChallenge(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;

    const result = dismissResolvedChallenge({
      challengeState: record.state.challengeState,
      hostId: record.state.hostId,
      actorId: player.id,
    });
    if (!result.ok) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'CHALLENGE_DISMISS_REJECTED',
        message: result.error,
      });
      return;
    }

    player.lastSeenAt = Date.now();
    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }

  public handlePlayAgain(ws: WebSocket): void {
    const ctx = this.getBinding(ws);
    if (!ctx) return;
    const { binding, record, player } = ctx;

    if (record.state.hostId !== player.id) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'HOST_ONLY',
        message: 'فقط المضيف يمكنه بدء مباراة جديدة في نفس الغرفة.',
      });
      return;
    }

    if (record.state.phase !== 'finished' && record.state.phase !== 'results') {
      return;
    }

    this.clearRoundTimer(binding.roomCode);
    record.matchSequence = (record.matchSequence ?? 1) + 1;
    record.state.phase = 'lobby';
    record.state.currentRound = null;
    record.state.completedRounds = [];
    // Keep usedLetters across rematches so the next match draws fresh unseen letters
    const cleanUsed = sanitizeUsedLetters(record.state.usedLetters);
    record.state.usedLetters = cleanUsed.length >= 26 ? cleanUsed.slice(-1) : cleanUsed;
    record.state.challengeState = createInitialChallengeMatchState(
      record.state.settings.totalRounds,
      record.state.challengeState?.usedQuestionIds ?? [],
    );
    for (const p of record.state.players) {
      p.totalScore = 0;
      p.isReady = p.isHost;
    }

    this.persist();
    this.broadcastRoomState(binding.roomCode);
  }
}

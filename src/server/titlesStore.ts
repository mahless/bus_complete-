import fs from 'fs';
import path from 'path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import type { TitleId } from '../data/titlesConfig.ts';
import {
  applyMatchQualificationToUser,
  buildPublicTitleBadge,
  buildPublicTitleSummary,
  createEmptyUserTitlesState,
  evaluatePlayerMatchForTitles,
  formatTitleAnnouncement,
  type PublicPlayerTitleBadge,
  type PublicTitleSummary,
  type TitleUnlockRecord,
  type UserTitlesState,
} from '../engine/titles.ts';
import type { PublicRoomState, TitleUnlockAnnouncement } from '../engine/types.ts';

interface PersistedTitlesDatabase {
  version: 1;
  users: Record<string, UserTitlesState>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const TITLES_FILE = path.join(DATA_DIR, 'titles-state.json');

function getFirebaseAdminAuth() {
  const projectId = firebaseConfig.projectId;
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

/**
 * Verifies a Firebase ID token without requiring IAM or Admin Firestore access.
 * Returns the verified Firebase Auth UID, or null when missing/invalid.
 */
export async function verifyFirebaseIdToken(
  token: string | undefined,
): Promise<{ uid: string; isAnonymous: boolean } | null> {
  const cleaned = token?.trim();
  if (!cleaned) return null;

  try {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(cleaned);
    if (!decoded.uid) return null;
    const provider = decoded.firebase?.sign_in_provider;
    return {
      uid: decoded.uid,
      isAnonymous: provider === 'anonymous',
    };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    console.warn('Firebase ID token verification failed:', code ?? 'unknown-error');
    return null;
  }
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
): Promise<{ uid: string; isAnonymous: boolean } | null> {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return verifyFirebaseIdToken(token);
}

/**
 * Extracts and verifies a Firebase ID token from either `X-Firebase-Id-Token`
 * (preferred so Cloud Run / proxy layers never intercept `Authorization: Bearer`)
 * or standard `Authorization: Bearer <token>`.
 */
export async function verifyFirebaseRequestAuth(
  headers: Record<string, string | string[] | undefined>,
): Promise<{ uid: string; isAnonymous: boolean } | null> {
  const customHeaderRaw = headers['x-firebase-id-token'];
  const customToken = Array.isArray(customHeaderRaw) ? customHeaderRaw[0] : customHeaderRaw;
  if (typeof customToken === 'string' && customToken.trim()) {
    return verifyFirebaseIdToken(customToken);
  }
  const authHeaderRaw = headers.authorization;
  const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : authHeaderRaw;
  return verifyFirebaseBearerToken(authHeader);
}

export class TitlesStore {
  private users = new Map<string, UserTitlesState>();
  private filePath: string;
  private persistEnabled: boolean;

  constructor(options?: { filePath?: string; persistEnabled?: boolean }) {
    this.filePath = options?.filePath ?? TITLES_FILE;
    this.persistEnabled = options?.persistEnabled ?? true;
    if (this.persistEnabled) {
      this.load();
    }
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedTitlesDatabase>;
      if (!parsed.users || typeof parsed.users !== 'object') return;
      for (const [uid, record] of Object.entries(parsed.users)) {
        if (record && typeof record === 'object' && record.uid === uid) {
          this.users.set(uid, record);
        }
      }
    } catch (error) {
      console.error('Failed to read persisted titles state, starting fresh:', error);
    }
  }

  private saveSync(): void {
    if (!this.persistEnabled) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const usersObj: Record<string, UserTitlesState> = {};
      for (const [uid, state] of this.users.entries()) {
        usersObj[uid] = state;
      }
      const payload: PersistedTitlesDatabase = {
        version: 1,
        users: usersObj,
      };
      const tempFile = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tempFile, this.filePath);
    } catch (error) {
      console.error('Failed to persist titles state:', error);
    }
  }

  private getOrCreate(uid: string): UserTitlesState {
    const existing = this.users.get(uid);
    if (existing) return existing;
    const fresh = createEmptyUserTitlesState(uid);
    this.users.set(uid, fresh);
    return fresh;
  }

  public getPublicBadge(uid: string | undefined): PublicPlayerTitleBadge {
    if (!uid) return buildPublicTitleBadge(null);
    return buildPublicTitleBadge(this.users.get(uid));
  }

  public getPublicSummary(uid: string | undefined, displayName?: string): PublicTitleSummary {
    if (!uid) return buildPublicTitleSummary(null, displayName);
    return buildPublicTitleSummary(this.users.get(uid), displayName);
  }

  public getOwnerPayload(uid: string): {
    summary: PublicTitleSummary;
    unseenUnlocks: TitleUnlockRecord[];
  } {
    const state = this.users.get(uid) ?? createEmptyUserTitlesState(uid);
    const unseenUnlocks = state.unlockHistory.filter((entry) => !entry.seenByOwner);
    return {
      summary: buildPublicTitleSummary(state),
      unseenUnlocks,
    };
  }

  public equipTitle(
    uid: string,
    titleId: TitleId | null,
  ):
    | { ok: true; badge: PublicPlayerTitleBadge; summary: PublicTitleSummary }
    | { ok: false; status: number; error: string } {
    const current = this.getOrCreate(uid);
    const validIds: Array<TitleId | null> = [null, 'fast', 'knowledge', 'bluffer'];
    if (!validIds.includes(titleId)) {
      return { ok: false, status: 400, error: 'اللقب المطلوب غير صالح.' };
    }
    if (titleId !== null && (current.tiers[titleId] ?? 'none') === 'none') {
      return { ok: false, status: 403, error: 'لا يمكن اختيار لقب لم يتم فتحه بعد.' };
    }
    const next: UserTitlesState = {
      ...current,
      equippedTitleId: titleId,
      updatedAt: Date.now(),
    };
    this.users.set(uid, next);
    this.saveSync();
    return {
      ok: true,
      badge: buildPublicTitleBadge(next),
      summary: buildPublicTitleSummary(next),
    };
  }

  public acknowledgeUnlocks(uid: string, eventIds: string[]): { ok: true; acknowledged: number } {
    const current = this.users.get(uid);
    if (!current || eventIds.length === 0) {
      return { ok: true, acknowledged: 0 };
    }
    const target = new Set(eventIds.filter((id) => typeof id === 'string' && id.length > 0));
    if (target.size === 0) return { ok: true, acknowledged: 0 };

    let acknowledged = 0;
    const nextHistory = current.unlockHistory.map((item) => {
      if (!item.seenByOwner && target.has(item.eventId)) {
        acknowledged += 1;
        return { ...item, seenByOwner: true };
      }
      return item;
    });

    if (acknowledged > 0) {
      this.users.set(uid, {
        ...current,
        unlockHistory: nextHistory,
        updatedAt: Date.now(),
      });
      this.saveSync();
    }
    return { ok: true, acknowledged };
  }

  /**
   * Authoritatively evaluates an approved, completed room match on the server
   * for all participants who have a verified Firebase Auth UID bound to their playerId.
   * Strictly idempotent per (uid, matchId).
   */
  public recordCompletedMatch(params: {
    matchId: string;
    room: Pick<PublicRoomState, 'phase' | 'players' | 'settings' | 'completedRounds'>;
    uidByPlayerId: Record<string, string>;
    nowMs?: number;
  }): {
    updatedBadgesByPlayerId: Record<string, PublicPlayerTitleBadge>;
    announcements: TitleUnlockAnnouncement[];
  } {
    const { matchId, room, uidByPlayerId, nowMs = Date.now() } = params;
    const updatedBadgesByPlayerId: Record<string, PublicPlayerTitleBadge> = {};
    const announcements: TitleUnlockAnnouncement[] = [];
    let anyChanged = false;

    const seenUidsInMatch = new Set<string>();

    for (const player of room.players) {
      const uid = uidByPlayerId[player.id];
      if (!uid || seenUidsInMatch.has(uid)) continue;
      seenUidsInMatch.add(uid);

      const evaluation = evaluatePlayerMatchForTitles(room, player.id);
      if (!evaluation.eligibleMatch) {
        updatedBadgesByPlayerId[player.id] = this.getPublicBadge(uid);
        continue;
      }

      const current = this.getOrCreate(uid);
      const applied = applyMatchQualificationToUser({
        current,
        matchId,
        qualifiedTitleIds: evaluation.qualifiedTitleIds,
        nowMs,
      });

      if (!applied.wasDuplicate) {
        this.users.set(uid, applied.next);
        anyChanged = true;
      }

      updatedBadgesByPlayerId[player.id] = buildPublicTitleBadge(applied.next);

      for (const unlock of applied.unlocked) {
        announcements.push({
          eventId: unlock.eventId,
          playerId: player.id,
          playerName: player.name,
          titleId: unlock.titleId,
          titleName: unlock.titleName,
          newTier: unlock.newTier,
          tierAdjective: unlock.tierAdjective,
          message: formatTitleAnnouncement(player.name, unlock.titleId, unlock.newTier),
          unlockedAt: unlock.unlockedAt,
        });
      }
    }

    if (anyChanged) {
      this.saveSync();
    }

    return { updatedBadgesByPlayerId, announcements };
  }
}

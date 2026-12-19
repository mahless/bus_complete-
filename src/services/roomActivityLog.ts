import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { PublicRoomState } from '../engine/types.ts';
import { db } from './firebase.ts';

export const ROOM_ACTIVITY_COLLECTION = 'roomActivityLogs';
export const OWNER_ADMIN_EMAIL = 'hazemwel@gmail.com';

export type RoomActivityPhase = PublicRoomState['phase'] | 'closed';

export interface RoomActivityLogEntry {
  roomCode: string;
  hostUid: string;
  hostName: string;
  playerNames: string[];
  memberUids: string[];
  phase: RoomActivityPhase;
  roundsPlayed: number;
  startedAtMs: number;
  lastActiveAtMs: number;
  updatedAtMs: number;
}

export function isOwnerAdminEmail(email: string | null | undefined, isAnonymous?: boolean): boolean {
  if (isAnonymous || !email) return false;
  return email.trim().toLowerCase() === OWNER_ADMIN_EMAIL;
}

function toEpochMs(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  return fallback;
}

function sanitizeLogName(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
}

/**
 * Helper used inside firestoreRoomClient.createRoom's atomic batch
 * so the room and its owner-only activity log are always created together.
 */
export function buildInitialActivityLogData(params: {
  roomCode: string;
  hostUid: string;
  hostName: string;
  nowMs: number;
}) {
  const hostName = sanitizeLogName(params.hostName) || 'لاعب';
  return {
    roomCode: params.roomCode,
    hostUid: params.hostUid,
    hostName,
    playerNames: [hostName],
    memberUids: [params.hostUid],
    phase: 'lobby' as const,
    roundsPlayed: 0,
    startedAtMs: params.nowMs,
    lastActiveAtMs: params.nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Best-effort, non-blocking append when a player joins an existing room.
 * Never disrupts gameplay if a legacy room has no activity log or network blips.
 */
export async function logActivityJoin(params: {
  roomCode: string;
  uid: string;
  playerName: string;
  phase?: PublicRoomState['phase'];
  roundsPlayed?: number;
}): Promise<void> {
  const cleanName = sanitizeLogName(params.playerName);
  if (!cleanName || !params.roomCode || !params.uid) return;
  try {
    const payload: Record<string, unknown> = {
      playerNames: arrayUnion(cleanName),
      memberUids: arrayUnion(params.uid),
      lastActiveAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    };
    if (params.phase) payload.phase = params.phase;
    if (typeof params.roundsPlayed === 'number' && Number.isFinite(params.roundsPlayed)) {
      payload.roundsPlayed = Math.max(0, Math.min(50, Math.round(params.roundsPlayed)));
    }
    await updateDoc(doc(db, ROOM_ACTIVITY_COLLECTION, params.roomCode), payload);
  } catch {
    // Non-blocking: ignore legacy rooms without a log document or transient errors
  }
}

/**
 * Best-effort state sync on meaningful room milestones only (startRound, finalizeVoting, claimHost, close).
 */
export async function logActivityUpdate(params: {
  roomCode: string;
  phase?: RoomActivityPhase;
  roundsPlayed?: number;
  hostUid?: string;
  hostName?: string;
}): Promise<void> {
  if (!params.roomCode) return;
  try {
    const payload: Record<string, unknown> = {
      lastActiveAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    };
    if (params.phase) payload.phase = params.phase;
    if (typeof params.roundsPlayed === 'number' && Number.isFinite(params.roundsPlayed)) {
      payload.roundsPlayed = Math.max(0, Math.min(50, Math.round(params.roundsPlayed)));
    }
    if (params.hostUid) payload.hostUid = params.hostUid;
    if (params.hostName) {
      const cleanHost = sanitizeLogName(params.hostName);
      if (cleanHost) payload.hostName = cleanHost;
    }
    await updateDoc(doc(db, ROOM_ACTIVITY_COLLECTION, params.roomCode), payload);
  } catch {
    // Non-blocking: ignore legacy rooms without a log document or transient errors
  }
}

export async function listRoomActivityLogs(maxItems = 30): Promise<RoomActivityLogEntry[]> {
  const q = query(
    collection(db, ROOM_ACTIVITY_COLLECTION),
    orderBy('updatedAt', 'desc'),
    limit(Math.max(1, Math.min(50, maxItems))),
  );
  const snap = await getDocs(q);
  const items: RoomActivityLogEntry[] = [];
  for (const d of snap.docs) {
    const data = d.data() as Record<string, unknown>;
    const now = Date.now();
    const startedAtMs = toEpochMs(data.startedAtMs, toEpochMs(data.createdAt, now));
    const lastActiveAtMs = toEpochMs(data.lastActiveAtMs, toEpochMs(data.updatedAt, startedAtMs));
    const updatedAtMs = toEpochMs(data.updatedAt, lastActiveAtMs);
    const playerNames = Array.isArray(data.playerNames)
      ? data.playerNames.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
      : [];
    const memberUids = Array.isArray(data.memberUids)
      ? data.memberUids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];

    items.push({
      roomCode: typeof data.roomCode === 'string' ? data.roomCode : d.id,
      hostUid: typeof data.hostUid === 'string' ? data.hostUid : '',
      hostName: typeof data.hostName === 'string' ? data.hostName : 'غير معروف',
      playerNames,
      memberUids,
      phase: (data.phase as RoomActivityPhase) || 'lobby',
      roundsPlayed: typeof data.roundsPlayed === 'number' ? data.roundsPlayed : 0,
      startedAtMs,
      lastActiveAtMs,
      updatedAtMs,
    });
  }
  return items;
}

export async function deleteRoomActivityLog(roomCode: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, ROOM_ACTIVITY_COLLECTION, roomCode));
    return true;
  } catch {
    return false;
  }
}

export async function clearRoomActivityLogs(roomCodes: string[]): Promise<boolean> {
  if (roomCodes.length === 0) return true;
  try {
    const batch = writeBatch(db);
    for (const code of roomCodes.slice(0, 50)) {
      batch.delete(doc(db, ROOM_ACTIVITY_COLLECTION, code));
    }
    await batch.commit();
    return true;
  } catch {
    return false;
  }
}

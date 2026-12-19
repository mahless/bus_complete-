import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { AvatarId, PublicRoomState } from '../engine/types.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  avatarId: AvatarId;
  matchesPlayed: number;
  matchesWon: number;
  totalPoints: number;
  bestScore: number;
}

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

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,8}$/;

function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
  return cleaned || 'لاعب';
}

function sanitizeAvatarId(raw: string): AvatarId {
  return VALID_AVATARS.has(raw as AvatarId) ? (raw as AvatarId) : 'bus_captain';
}

export async function ensureCloudUserProfile(
  uid: string,
  fallbackName: string,
  fallbackAvatar: AvatarId,
): Promise<CloudUserProfile> {
  if (!ID_PATTERN.test(uid)) {
    throw new Error('Invalid user ID.');
  }
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: typeof data.displayName === 'string' ? data.displayName : sanitizeDisplayName(fallbackName),
        avatarId: sanitizeAvatarId(String(data.avatarId ?? fallbackAvatar)),
        matchesPlayed: typeof data.matchesPlayed === 'number' ? data.matchesPlayed : 0,
        matchesWon: typeof data.matchesWon === 'number' ? data.matchesWon : 0,
        totalPoints: typeof data.totalPoints === 'number' ? data.totalPoints : 0,
        bestScore: typeof data.bestScore === 'number' ? data.bestScore : 0,
      };
    }

    const displayName = sanitizeDisplayName(fallbackName);
    const avatarId = sanitizeAvatarId(fallbackAvatar);
    await setDoc(ref, {
      uid,
      displayName,
      avatarId,
      matchesPlayed: 0,
      matchesWon: 0,
      totalPoints: 0,
      bestScore: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid,
      displayName,
      avatarId,
      matchesPlayed: 0,
      matchesWon: 0,
      totalPoints: 0,
      bestScore: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCloudUserProfile(
  uid: string,
  onUpdate: (profile: CloudUserProfile) => void,
): Unsubscribe {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      onUpdate({
        uid,
        displayName: typeof data.displayName === 'string' ? data.displayName : 'لاعب',
        avatarId: sanitizeAvatarId(String(data.avatarId ?? 'bus_captain')),
        matchesPlayed: typeof data.matchesPlayed === 'number' ? data.matchesPlayed : 0,
        matchesWon: typeof data.matchesWon === 'number' ? data.matchesWon : 0,
        totalPoints: typeof data.totalPoints === 'number' ? data.totalPoints : 0,
        bestScore: typeof data.bestScore === 'number' ? data.bestScore : 0,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export async function updateCloudUserProfile(
  uid: string,
  displayName: string,
  avatarId: AvatarId,
): Promise<void> {
  if (!ID_PATTERN.test(uid)) return;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      displayName: sanitizeDisplayName(displayName),
      avatarId: sanitizeAvatarId(avatarId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncCloudRoomSnapshot(
  hostUid: string,
  room: PublicRoomState,
  isCreate: boolean,
): Promise<void> {
  if (!ID_PATTERN.test(hostUid) || !ROOM_CODE_PATTERN.test(room.code)) return;
  const path = `rooms/${room.code}`;
  const ref = doc(db, 'rooms', room.code);

  const totalRounds = Math.min(10, Math.max(1, Math.round(room.settings.totalRounds)));
  const categoriesCount = Math.min(12, Math.max(2, room.settings.categories.length));
  const playerCount = Math.min(16, Math.max(1, room.players.length));

  try {
    if (isCreate) {
      await setDoc(ref, {
        code: room.code,
        hostUid,
        status: 'lobby',
        totalRounds,
        categoriesCount,
        playerCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingSnap = await getDoc(ref);
      if (!existingSnap.exists()) return;
      if (existingSnap.data().status === 'archived') return;

      await updateDoc(ref, {
        status: room.phase,
        categoriesCount,
        playerCount,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AvatarId,
  MatchHistoryPlayer,
  MatchHistoryRecord,
  PublicRoomState,
} from '../engine/types.ts';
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

export async function saveCloudMatchAndStats(
  uid: string,
  room: PublicRoomState,
  currentPlayerId: string,
): Promise<MatchHistoryRecord | null> {
  if (!ID_PATTERN.test(uid) || !ROOM_CODE_PATTERN.test(room.code)) return null;
  if (room.completedRounds.length === 0) return null;

  const uniqueCounts = new Map<string, number>();
  const duplicateCounts = new Map<string, number>();
  for (const r of room.completedRounds) {
    for (const s of r.playerSummaries) {
      uniqueCounts.set(s.playerId, (uniqueCounts.get(s.playerId) ?? 0) + s.uniqueCount);
      duplicateCounts.set(s.playerId, (duplicateCounts.get(s.playerId) ?? 0) + s.duplicateCount);
    }
  }

  const sortedPlayers = [...room.players].sort((a, b) => b.totalScore - a.totalScore).slice(0, 16);
  const winner = sortedPlayers[0];
  if (!winner) return null;

  const finishedAt = room.completedRounds[room.completedRounds.length - 1]?.scoredAt ?? Date.now();
  const matchId = `m_${room.code}_${finishedAt}_${uid.slice(0, 8)}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const letters = room.completedRounds.map((r) => r.letter.slice(0, 4)).slice(0, 15);

  const playersSummary: MatchHistoryPlayer[] = sortedPlayers.map((p, idx) => ({
    playerId: p.id,
    name: sanitizeDisplayName(p.name),
    avatarId: sanitizeAvatarId(p.avatarId),
    totalScore: Math.min(10000, Math.max(0, Math.round(p.totalScore))),
    rank: idx + 1,
    uniqueAnswers: uniqueCounts.get(p.id) ?? 0,
    duplicateAnswers: duplicateCounts.get(p.id) ?? 0,
  }));

  const matchPath = `matchRecords/${matchId}`;
  const matchRef = doc(db, 'matchRecords', matchId);

  try {
    const existing = await getDoc(matchRef);
    if (!existing.exists()) {
      await setDoc(matchRef, {
        id: matchId,
        ownerId: uid,
        roomCode: room.code,
        winnerName: sanitizeDisplayName(winner.name),
        winnerScore: Math.min(10000, Math.max(0, Math.round(winner.totalScore))),
        totalRounds: Math.min(10, Math.max(1, room.completedRounds.length)),
        categoriesCount: Math.min(12, Math.max(2, room.settings.categories.length)),
        letters: letters.length > 0 ? letters : ['أ'],
        players: playersSummary,
        finishedAt: Math.max(1, Math.round(finishedAt)),
        createdAt: serverTimestamp(),
      });

      // Update user lifetime stats strictly matching Action 2 in firestore.rules
      const mySummary = playersSummary.find((p) => p.playerId === currentPlayerId);
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists() && mySummary) {
        const uData = userSnap.data();
        const prevPlayed = typeof uData.matchesPlayed === 'number' ? uData.matchesPlayed : 0;
        const prevWon = typeof uData.matchesWon === 'number' ? uData.matchesWon : 0;
        const prevTotalPoints = typeof uData.totalPoints === 'number' ? uData.totalPoints : 0;
        const prevBest = typeof uData.bestScore === 'number' ? uData.bestScore : 0;

        await updateDoc(userRef, {
          matchesPlayed: prevPlayed + 1,
          matchesWon: prevWon + (mySummary.rank === 1 ? 1 : 0),
          totalPoints: prevTotalPoints + mySummary.totalScore,
          bestScore: Math.max(prevBest, mySummary.totalScore),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return {
      id: matchId,
      roomCode: room.code,
      finishedAt,
      totalRounds: room.completedRounds.length,
      letters,
      categoriesCount: room.settings.categories.length,
      winnerName: sanitizeDisplayName(winner.name),
      winnerScore: winner.totalScore,
      players: playersSummary,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, matchPath);
  }
}

export async function fetchCloudMatchHistory(uid: string): Promise<MatchHistoryRecord[]> {
  if (!ID_PATTERN.test(uid)) return [];
  const path = 'matchRecords';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    const records: MatchHistoryRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      records.push({
        id: String(d.id ?? docSnap.id),
        roomCode: String(d.roomCode ?? ''),
        finishedAt: typeof d.finishedAt === 'number' ? d.finishedAt : 0,
        totalRounds: typeof d.totalRounds === 'number' ? d.totalRounds : 1,
        letters: Array.isArray(d.letters) ? d.letters.map(String) : [],
        categoriesCount: typeof d.categoriesCount === 'number' ? d.categoriesCount : 6,
        winnerName: String(d.winnerName ?? 'لاعب'),
        winnerScore: typeof d.winnerScore === 'number' ? d.winnerScore : 0,
        players: Array.isArray(d.players) ? (d.players as MatchHistoryPlayer[]) : [],
      });
    });
    return records.sort((a, b) => b.finishedAt - a.finishedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

import type { User } from 'firebase/auth';
import type { TitleId } from '../data/titlesConfig.ts';
import type {
  PublicPlayerTitleBadge,
  PublicTitleSummary,
  TitleUnlockRecord,
} from '../engine/titles.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { apiJson, type ApiResult } from './apiClient.ts';
import {
  acknowledgeTitleUnlocksInFirestore,
  equipTitleInFirestore,
  fetchMyTitlesFromFirestore,
  fetchPublicTitlesFromFirestore,
} from './titlesFirestore.ts';

export async function getAuthHeader(
  user: User | null,
  forceRefresh = false,
): Promise<Record<string, string>> {
  if (!user) return {};
  try {
    const token = await user.getIdToken(forceRefresh);
    return token ? { 'X-Firebase-Id-Token': token } : {};
  } catch {
    return {};
  }
}

export async function fetchMyTitles(
  user: User,
): Promise<ApiResult<{ summary: PublicTitleSummary; unseenUnlocks: TitleUnlockRecord[] }>> {
  const res = await fetchMyTitlesFromFirestore(user.uid);
  if (res.ok) {
    return { ok: true, status: 200, data: res.data };
  }
  return { ok: false, status: res.status, error: res.error };
}

export async function fetchPlayerTitles(
  roomCode: string,
  playerId: string,
  displayName?: string,
): Promise<ApiResult<{ summary: PublicTitleSummary }>> {
  // In Firestore rooms playerId is the Firebase Auth UID (doesn't start with 'pl_').
  if (playerId && !playerId.startsWith('pl_')) {
    const fsRes = await fetchPublicTitlesFromFirestore(playerId, displayName);
    if (fsRes.ok) {
      return { ok: true, status: 200, data: fsRes.data };
    }
    return { ok: false, status: fsRes.status, error: fsRes.error };
  }
  return apiJson<{ summary: PublicTitleSummary }>(
    `/api/titles/player/${encodeURIComponent(roomCode)}/${encodeURIComponent(playerId)}`,
    { method: 'GET' },
    1,
  );
}

export async function equipMyTitle(
  user: User,
  titleId: TitleId | null,
): Promise<ApiResult<{ badge: PublicPlayerTitleBadge; summary: PublicTitleSummary }>> {
  const res = await equipTitleInFirestore(user.uid, titleId);
  if (res.ok) {
    return { ok: true, status: 200, data: res.data };
  }
  return { ok: false, status: res.status, error: res.error };
}

export async function acknowledgeTitleUnlocks(
  user: User,
  eventIds: string[],
): Promise<ApiResult<{ ok: true; acknowledged: number }>> {
  if (eventIds.length === 0) {
    return { ok: true, status: 200, data: { ok: true, acknowledged: 0 } };
  }
  const res = await acknowledgeTitleUnlocksInFirestore(user.uid, eventIds);
  if (res.ok) {
    return { ok: true, status: 200, data: res };
  }
  return { ok: false, status: 500, error: res.error };
}

export async function bindRoomAuthUid(params: {
  user: User;
  roomCode: string;
  playerId: string;
  sessionToken: string;
}): Promise<ApiResult<{ room: PublicRoomState }>> {
  const headers = await getAuthHeader(params.user);
  return apiJson<{ room: PublicRoomState }>(
    `/api/rooms/${encodeURIComponent(params.roomCode)}/bind-auth`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        playerId: params.playerId,
        sessionToken: params.sessionToken,
      }),
    },
    1,
  );
}

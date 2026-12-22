import type { User } from 'firebase/auth';
import type { TitleId } from '../data/titlesConfig.ts';
import type {
  PublicPlayerTitleBadge,
  PublicTitleSummary,
  TitleUnlockRecord,
} from '../engine/titles.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { apiJson, type ApiResult } from './apiClient.ts';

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
  let headers = await getAuthHeader(user);
  let res = await apiJson<{ summary: PublicTitleSummary; unseenUnlocks: TitleUnlockRecord[] }>(
    '/api/titles/me',
    { method: 'GET', headers },
    1,
  );
  if (!res.ok && res.status === 401) {
    headers = await getAuthHeader(user, true);
    if (headers['X-Firebase-Id-Token']) {
      res = await apiJson<{ summary: PublicTitleSummary; unseenUnlocks: TitleUnlockRecord[] }>(
        '/api/titles/me',
        { method: 'GET', headers },
        0,
      );
    }
  }
  return res;
}

export async function fetchPlayerTitles(
  roomCode: string,
  playerId: string,
): Promise<ApiResult<{ summary: PublicTitleSummary }>> {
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
  let headers = await getAuthHeader(user);
  let res = await apiJson<{ badge: PublicPlayerTitleBadge; summary: PublicTitleSummary }>(
    '/api/titles/equip',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ titleId }),
    },
    1,
  );
  if (!res.ok && res.status === 401) {
    headers = await getAuthHeader(user, true);
    if (headers['X-Firebase-Id-Token']) {
      res = await apiJson<{ badge: PublicPlayerTitleBadge; summary: PublicTitleSummary }>(
        '/api/titles/equip',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ titleId }),
        },
        0,
      );
    }
  }
  return res;
}

export async function acknowledgeTitleUnlocks(
  user: User,
  eventIds: string[],
): Promise<ApiResult<{ ok: true; acknowledged: number }>> {
  if (eventIds.length === 0) {
    return { ok: true, status: 200, data: { ok: true, acknowledged: 0 } };
  }
  const headers = await getAuthHeader(user);
  return apiJson<{ ok: true; acknowledged: number }>(
    '/api/titles/ack-unlock',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ eventIds }),
    },
    1,
  );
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

import type { User } from 'firebase/auth';
import type { TitleId } from '../data/titlesConfig.ts';
import type {
  PublicPlayerTitleBadge,
  PublicTitleSummary,
  TitleUnlockRecord,
} from '../engine/titles.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { apiJson, type ApiResult } from './apiClient.ts';

export async function getAuthHeader(user: User | null): Promise<Record<string, string>> {
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export async function fetchMyTitles(
  user: User,
): Promise<ApiResult<{ summary: PublicTitleSummary; unseenUnlocks: TitleUnlockRecord[] }>> {
  const headers = await getAuthHeader(user);
  return apiJson<{ summary: PublicTitleSummary; unseenUnlocks: TitleUnlockRecord[] }>(
    '/api/titles/me',
    { method: 'GET', headers },
    1,
  );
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
  const headers = await getAuthHeader(user);
  return apiJson<{ badge: PublicPlayerTitleBadge; summary: PublicTitleSummary }>(
    '/api/titles/equip',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ titleId }),
    },
    1,
  );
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

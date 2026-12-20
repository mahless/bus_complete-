import type { AvatarId, PlayerProfile, SessionCredentials } from '../engine/types.ts';

const PROFILE_KEY = 'autobus_player_profile_v1';
const SESSION_KEY = 'autobus_active_session_v1';
const SOUND_KEY = 'autobus_sound_enabled_v1';
const DRAFTS_PREFIX = 'autobus_drafts_v1_';

const ACTIVE_AVATAR_IDS = new Set<AvatarId>([
  'bus_captain',
  'desert_fox',
  'falcon',
  'jasmine',
  'nile_cat',
  'compass',
]);

export function loadPlayerProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return { name: '', avatarId: 'bus_captain' };
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const candidate = parsed.avatarId as AvatarId;
    return {
      name: typeof parsed.name === 'string' ? parsed.name.slice(0, 24) : '',
      avatarId: ACTIVE_AVATAR_IDS.has(candidate) ? candidate : 'bus_captain',
    };
  } catch {
    return { name: '', avatarId: 'bus_captain' };
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveSession(): SessionCredentials | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionCredentials>;
    if (
      typeof parsed.roomCode === 'string' &&
      typeof parsed.playerId === 'string' &&
      typeof parsed.sessionToken === 'string'
    ) {
      return {
        roomCode: parsed.roomCode,
        playerId: parsed.playerId,
        sessionToken: parsed.sessionToken,
        transport: parsed.transport === 'firestore' ? 'firestore' : 'ws',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveActiveSession(creds: SessionCredentials): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(creds));
  } catch {
    // Ignore storage errors
  }
}

export function clearActiveSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadRoundDrafts(roomCode: string, roundNumber: number): Record<string, string> {
  try {
    const raw = localStorage.getItem(`${DRAFTS_PREFIX}${roomCode}_${roundNumber}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveRoundDrafts(
  roomCode: string,
  roundNumber: number,
  answers: Record<string, string>,
): void {
  try {
    localStorage.setItem(`${DRAFTS_PREFIX}${roomCode}_${roundNumber}`, JSON.stringify(answers));
  } catch {
    // Ignore storage errors
  }
}

export function clearRoundDrafts(roomCode: string, roundNumber: number): void {
  try {
    localStorage.removeItem(`${DRAFTS_PREFIX}${roomCode}_${roundNumber}`);
  } catch {
    // Ignore
  }
}

export function loadSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore
  }
}

const OWNED_WS_ROOMS_KEY = 'autobus_owned_ws_rooms_v1';

export interface OwnedWsRoomToken {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  savedAt: number;
}

export function loadOwnedWsRooms(): Record<string, OwnedWsRoomToken> {
  try {
    const raw = localStorage.getItem(OWNED_WS_ROOMS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, OwnedWsRoomToken>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveOwnedWsRoom(roomCode: string, playerId: string, sessionToken: string): void {
  try {
    const clean = roomCode.trim().toUpperCase();
    const map = loadOwnedWsRooms();
    map[clean] = { roomCode: clean, playerId, sessionToken, savedAt: Date.now() };
    const entries = Object.values(map)
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, 15);
    const trimmed: Record<string, OwnedWsRoomToken> = {};
    for (const item of entries) {
      trimmed[item.roomCode] = item;
    }
    localStorage.setItem(OWNED_WS_ROOMS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore
  }
}

export function removeOwnedWsRoom(roomCode: string): void {
  try {
    const clean = roomCode.trim().toUpperCase();
    const map = loadOwnedWsRooms();
    if (clean in map) {
      delete map[clean];
      localStorage.setItem(OWNED_WS_ROOMS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore
  }
}

const RECENT_LETTERS_KEY = 'autobus_recent_letters_v1';

export function loadRecentUsedLetters(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_LETTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string').slice(-26)
      : [];
  } catch {
    return [];
  }
}

export function recordRecentUsedLetter(letter: string): void {
  try {
    const clean = letter.trim();
    if (!clean) return;
    const current = loadRecentUsedLetters();
    if (current.includes(clean)) return;
    const next = [...current, clean];
    // Reset cleanly to [clean] once the full 26-letter deck has cycled
    const stored = next.length >= 26 ? [clean] : next;
    localStorage.setItem(RECENT_LETTERS_KEY, JSON.stringify(stored));
  } catch {
    // Ignore storage quota errors
  }
}

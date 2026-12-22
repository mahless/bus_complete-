import fs from 'fs';
import path from 'path';
import type { PublicRoomState } from '../engine/types.ts';

export interface StoredPlayerAuth {
  playerId: string;
  tokenHash: string;
}

export interface PersistedRoomRecord {
  state: Omit<PublicRoomState, 'serverNow'>;
  authTokens: Record<string, string>; // playerId -> sha256(sessionToken)
  /** Monotonically increasing per-room match counter so rematches get distinct matchIds */
  matchSequence?: number;
  /** Server-verified Firebase Auth UIDs bound to room playerIds (never broadcast publicly) */
  uidByPlayerId?: Record<string, string>;
  /** Server-side guard ensuring each completed match is processed for titles at most once */
  processedTitleMatchIds?: string[];
}

export interface PersistedDatabase {
  version: 1;
  rooms: Record<string, PersistedRoomRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'autobus-state.json');

export function loadPersistedDatabase(): PersistedDatabase {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return { version: 1, rooms: {} };
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
    return {
      version: 1,
      rooms: parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {},
    };
  } catch (error) {
    console.error('Failed to read persisted state, starting fresh:', error);
    return { version: 1, rooms: {} };
  }
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;
let latestSnapshot: PersistedDatabase | null = null;

export function savePersistedDatabaseSync(data: PersistedDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tempFile = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempFile, STATE_FILE);
  } catch (error) {
    console.error('Failed to persist state:', error);
  }
}

export function schedulePersistDatabase(data: PersistedDatabase): void {
  latestSnapshot = data;
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    if (latestSnapshot) {
      savePersistedDatabaseSync(latestSnapshot);
      latestSnapshot = null;
    }
  }, 250);
}

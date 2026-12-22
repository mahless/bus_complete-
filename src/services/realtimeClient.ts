import type {
  AvatarId,
  Category,
  ClientWSMessage,
  PublicRoomState,
  RoundEndReason,
  ServerWSMessage,
  SessionCredentials,
  TitleUnlockAnnouncement,
} from '../engine/types.ts';

import { loadRoundDrafts } from './sessionStorage.ts';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface RealtimeListeners {
  onRoomState: (room: PublicRoomState, serverOffsetMs: number) => void;
  onRoundLocked: (info: {
    endedByPlayerId: string | null;
    endedByName: string | null;
    reason: RoundEndReason;
  }) => void;
  onRoomLeft: () => void;
  onError: (code: string, message: string) => void;
  onConnectionChange: (state: ConnectionState) => void;
  onTitleUnlocked?: (announcement: TitleUnlockAnnouncement) => void;
}

/**
 * Dedicated Realtime Synchronization client over WebSockets with:
 * - Automatic jittered exponential-backoff reconnect + instant online/visibility recovery
 * - Pending answer buffer flushed automatically on reconnect and right on round lock
 * - Server clock offset estimation (server-authoritative timer sync)
 */
export class RealtimeClient {
  private ws: WebSocket | null = null;
  private creds: SessionCredentials | null = null;
  private listeners: RealtimeListeners;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private networkCleanup: (() => void) | null = null;
  private reconnectAttempt = 0;
  private closedManually = false;
  private serverOffsetMs = 0;
  private latestDrafts: Record<string, string> = {};
  private latestDraftRound = -1;
  private pendingAnswerSync: Record<string, string> | null = null;
  private pendingVotes: Record<string, boolean> = {};
  private pendingDuplicates: Record<string, boolean> = {};
  private pendingFinalize = false;
  private lastKnownPhase: PublicRoomState['phase'] | null = null;
  private lastKnownRound = -1;

  constructor(listeners: RealtimeListeners) {
    this.listeners = listeners;
  }

  public connect(creds: SessionCredentials): void {
    this.creds = creds;
    this.closedManually = false;
    this.reconnectAttempt = 0;
    this.pendingAnswerSync = null;
    this.attachNetworkRecovery();
    this.openSocket();
  }

  public disconnect(): void {
    this.closedManually = true;
    this.creds = null;
    this.pendingAnswerSync = null;
    this.pendingVotes = {};
    this.pendingFinalize = false;
    this.latestDrafts = {};
    this.latestDraftRound = -1;
    this.lastKnownPhase = null;
    this.lastKnownRound = -1;
    this.detachNetworkRecovery();
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.listeners.onConnectionChange('disconnected');
  }

  private attachNetworkRecovery(): void {
    this.detachNetworkRecovery();
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const handleRecover = () => {
      if (this.closedManually || !this.creds) return;
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        this.reconnectAttempt = 0;
        this.openSocket();
      } else if (this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', clientTime: Date.now() });
        if (this.pendingAnswerSync) {
          const payload = this.pendingAnswerSync;
          if (this.send({ type: 'round:sync_answers', answers: payload })) {
            this.pendingAnswerSync = null;
          }
        }
      }
    };

    window.addEventListener('online', handleRecover);
    document.addEventListener('visibilitychange', handleRecover);
    this.networkCleanup = () => {
      window.removeEventListener('online', handleRecover);
      document.removeEventListener('visibilitychange', handleRecover);
    };
  }

  private detachNetworkRecovery(): void {
    this.networkCleanup?.();
    this.networkCleanup = null;
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private buildWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  private flushLatestDraftsForRound(roundNumber: number): void {
    const roomCode = this.creds?.roomCode;
    const stored = roomCode && roundNumber > 0 ? loadRoundDrafts(roomCode, roundNumber) : {};
    const mem = this.latestDraftRound === roundNumber ? this.latestDrafts : {};
    const merged: Record<string, string> = { ...stored };
    for (const [k, v] of Object.entries(mem)) {
      if (v.trim().length >= (merged[k] ?? '').trim().length) {
        merged[k] = v;
      }
    }
    if (Object.values(merged).some((v) => v.trim().length > 0)) {
      this.syncAnswers(merged, roundNumber);
    }
  }

  private openSocket(): void {
    if (!this.creds || this.closedManually) return;
    this.clearTimers();

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Ignore
      }
    }

    this.listeners.onConnectionChange(this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    const socket = new WebSocket(this.buildWsUrl());
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || !this.creds) return;
      this.reconnectAttempt = 0;
      this.listeners.onConnectionChange('connected');
      this.send({
        type: 'auth:subscribe',
        roomCode: this.creds.roomCode,
        playerId: this.creds.playerId,
        sessionToken: this.creds.sessionToken,
      });

      // Immediately flush any answers typed during a transient disconnect
      if (this.pendingAnswerSync) {
        const payload = this.pendingAnswerSync;
        this.pendingAnswerSync = null;
        this.send({ type: 'round:sync_answers', answers: payload });
      } else if (
        (this.lastKnownPhase === 'playing' || this.lastKnownPhase === 'reviewing') &&
        this.lastKnownRound > 0
      ) {
        this.flushLatestDraftsForRound(this.lastKnownRound);
      }

      // Flush any host votes or finalize click queued during a transient WebSocket drop
      if (Object.keys(this.pendingVotes).length > 0) {
        const queuedVotes = { ...this.pendingVotes };
        if (this.send({ type: 'review:cast_bulk_votes', votes: queuedVotes })) {
          this.pendingVotes = {};
        }
      }
      if (Object.keys(this.pendingDuplicates).length > 0) {
        const queuedDups = Object.entries(this.pendingDuplicates);
        this.pendingDuplicates = {};
        for (const [answerKey, isDuplicate] of queuedDups) {
          if (!this.send({ type: 'review:set_duplicate', answerKey, isDuplicate })) {
            this.pendingDuplicates[answerKey] = isDuplicate;
          }
        }
      }
      if (this.pendingFinalize) {
        if (this.send({ type: 'review:finalize_voting' })) {
          this.pendingFinalize = false;
        }
      }

      this.send({ type: 'ping', clientTime: Date.now() });

      this.pingTimer = setInterval(() => {
        this.send({ type: 'ping', clientTime: Date.now() });
      }, 20000);
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerWSMessage;
        switch (msg.type) {
          case 'pong': {
            const rtt = Math.max(0, Date.now() - msg.clientTime);
            this.serverOffsetMs = msg.serverNow + Math.round(rtt / 2) - Date.now();
            break;
          }
          case 'room:state': {
            const estimatedOffset = msg.room.serverNow - Date.now();
            // Smooth clock offset update
            this.serverOffsetMs =
              this.serverOffsetMs === 0
                ? estimatedOffset
                : Math.round(this.serverOffsetMs * 0.6 + estimatedOffset * 0.4);

            const roundNum = msg.room.currentRound?.roundNumber ?? -1;
            const prevPhase = this.lastKnownPhase;
            this.lastKnownPhase = msg.room.phase;
            this.lastKnownRound = roundNum;

            // Reset local draft buffer when entering a fresh playing round
            if (msg.room.phase === 'playing' && roundNum > 0 && this.latestDraftRound !== roundNum) {
              this.latestDraftRound = roundNum;
              this.latestDrafts = {};
              this.pendingAnswerSync = null;
              this.pendingVotes = {};
              this.pendingFinalize = false;
            }
            if (msg.room.phase !== 'reviewing') {
              this.pendingVotes = {};
              this.pendingFinalize = false;
            }

            // If round just transitioned to reviewing, flush any final typed answers within the server's grace window
            if (prevPhase === 'playing' && msg.room.phase === 'reviewing' && roundNum > 0) {
              this.flushLatestDraftsForRound(roundNum);
            }

            this.listeners.onRoomState(msg.room, this.serverOffsetMs);
            break;
          }
          case 'round:locked':
            // Immediately push any last-millisecond local drafts before PlayScreen unmounts
            if (this.lastKnownRound > 0) {
              this.flushLatestDraftsForRound(this.lastKnownRound);
            }
            this.listeners.onRoundLocked({
              endedByPlayerId: msg.endedByPlayerId,
              endedByName: msg.endedByName,
              reason: msg.reason,
            });
            break;
          case 'title:unlocked':
            this.listeners.onTitleUnlocked?.(msg.announcement);
            break;
          case 'room:left':
            this.listeners.onRoomLeft();
            break;
          case 'error':
            this.listeners.onError(msg.code, msg.message);
            break;
        }
      } catch {
        // Ignore malformed messages
      }
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.clearTimers();
      if (this.closedManually || !this.creds) {
        this.listeners.onConnectionChange('disconnected');
        return;
      }
      this.listeners.onConnectionChange('reconnecting');
      const jitter = Math.floor(Math.random() * 300);
      const delay = Math.min(8000, 600 * Math.pow(1.5, this.reconnectAttempt)) + jitter;
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => {
        this.openSocket();
      }, delay);
    };

    socket.onerror = () => {
      // onclose handles retry
    };
  }

  public send(message: ClientWSMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(message));
    return true;
  }

  public toggleReady(): void {
    this.send({ type: 'player:toggle_ready' });
  }

  public updateProfile(name: string, avatarId: AvatarId): void {
    this.send({ type: 'player:update_profile', name, avatarId });
  }

  public updateSettings(payload: { totalRounds?: number; categories?: Category[] }): void {
    this.send({ type: 'room:update_settings', ...payload });
  }

  public startRound(): void {
    this.latestDrafts = {};
    this.pendingAnswerSync = null;
    this.send({ type: 'room:start_round' });
  }

  public syncAnswers(answers: Record<string, string>, roundNumber?: number): void {
    this.latestDrafts = { ...answers };
    if (typeof roundNumber === 'number') {
      this.latestDraftRound = roundNumber;
    } else if (this.lastKnownRound > 0) {
      this.latestDraftRound = this.lastKnownRound;
    }
    const sent = this.send({ type: 'round:sync_answers', answers });
    if (!sent) {
      this.pendingAnswerSync = { ...answers };
    } else {
      this.pendingAnswerSync = null;
    }
  }

  public retryFlushAnswers(
    roundNumber: number,
    extraDrafts?: Record<string, string>,
  ): Promise<boolean> {
    if (extraDrafts) {
      this.latestDrafts = { ...this.latestDrafts, ...extraDrafts };
      this.latestDraftRound = roundNumber;
    }
    this.flushLatestDraftsForRound(roundNumber);
    return Promise.resolve(this.pendingAnswerSync === null);
  }

  public triggerAutobusComplete(answers: Record<string, string>): void {
    this.latestDrafts = { ...answers };
    const sent = this.send({ type: 'round:autobus_complete', answers });
    if (!sent) {
      this.pendingAnswerSync = { ...answers };
    }
  }

  public castVote(answerKey: string, approve: boolean): void {
    if (!approve) {
      delete this.pendingDuplicates[answerKey];
    }
    if (!this.send({ type: 'review:cast_vote', answerKey, approve })) {
      this.pendingVotes[answerKey] = approve;
    }
  }

  public setDuplicate(answerKey: string, isDuplicate: boolean): void {
    if (isDuplicate) {
      this.pendingVotes[answerKey] = true;
    }
    if (!this.send({ type: 'review:set_duplicate', answerKey, isDuplicate })) {
      this.pendingDuplicates[answerKey] = isDuplicate;
    }
  }

  public castBulkVotes(votes: Record<string, boolean>): void {
    if (Object.keys(votes).length === 0) return;
    if (!this.send({ type: 'review:cast_bulk_votes', votes })) {
      Object.assign(this.pendingVotes, votes);
    }
  }

  public async finalizeVoting(): Promise<boolean> {
    if (Object.keys(this.pendingVotes).length > 0) {
      const queuedVotes = { ...this.pendingVotes };
      if (this.send({ type: 'review:cast_bulk_votes', votes: queuedVotes })) {
        this.pendingVotes = {};
      }
    }
    if (Object.keys(this.pendingDuplicates).length > 0) {
      const queuedDups = Object.entries(this.pendingDuplicates);
      this.pendingDuplicates = {};
      for (const [answerKey, isDuplicate] of queuedDups) {
        if (!this.send({ type: 'review:set_duplicate', answerKey, isDuplicate })) {
          this.pendingDuplicates[answerKey] = isDuplicate;
        }
      }
    }
    const sent = this.send({ type: 'review:finalize_voting' });
    if (!sent) {
      this.pendingFinalize = true;
      this.listeners.onError(
        'NETWORK_RETRY',
        'جارٍ إعادة الاتصال بالخادم — سيتم اعتماد النتائج تلقائيًا فور عودة الاتصال.',
      );
      return false;
    }
    this.pendingFinalize = false;
    return true;
  }

  public claimHost(): void {
    this.send({ type: 'room:claim_host' });
  }

  public nextRound(): void {
    this.latestDrafts = {};
    this.pendingAnswerSync = null;
    this.send({ type: 'room:next_round' });
  }

  public playAgain(): void {
    this.latestDrafts = {};
    this.pendingAnswerSync = null;
    this.send({ type: 'room:play_again' });
  }

  public leaveRoom(): void {
    this.send({ type: 'room:leave' });
  }

  public submitChallengeAnswer(answer: string): void {
    this.send({ type: 'challenge:submit_answer', answer });
  }

  public reviewChallengeSubmission(playerId: string, approve: boolean): void {
    this.send({ type: 'challenge:review_submission', playerId, approve });
  }

  public closeChallengeNoWinner(): void {
    this.send({ type: 'challenge:close_no_winner' });
  }

  public dismissChallenge(): void {
    this.send({ type: 'challenge:dismiss' });
  }
}

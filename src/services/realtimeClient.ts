import type {
  AvatarId,
  Category,
  ClientWSMessage,
  PublicRoomState,
  RoundEndReason,
  ServerWSMessage,
  SessionCredentials,
} from '../engine/types.ts';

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
}

/**
 * Dedicated Realtime Synchronization client over WebSockets with:
 * - Automatic exponential-backoff reconnect
 * - Server clock offset estimation (server-authoritative timer sync)
 * - Clean subscribe/unsubscribe lifecycle
 */
export class RealtimeClient {
  private ws: WebSocket | null = null;
  private creds: SessionCredentials | null = null;
  private listeners: RealtimeListeners;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private closedManually = false;
  private serverOffsetMs = 0;

  constructor(listeners: RealtimeListeners) {
    this.listeners = listeners;
  }

  public connect(creds: SessionCredentials): void {
    this.creds = creds;
    this.closedManually = false;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  public disconnect(): void {
    this.closedManually = true;
    this.creds = null;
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
            this.listeners.onRoomState(msg.room, this.serverOffsetMs);
            break;
          }
          case 'round:locked':
            this.listeners.onRoundLocked({
              endedByPlayerId: msg.endedByPlayerId,
              endedByName: msg.endedByName,
              reason: msg.reason,
            });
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
      const delay = Math.min(10000, 800 * Math.pow(1.6, this.reconnectAttempt));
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
    this.send({ type: 'room:start_round' });
  }

  public syncAnswers(answers: Record<string, string>): void {
    this.send({ type: 'round:sync_answers', answers });
  }

  public triggerAutobusComplete(answers: Record<string, string>): void {
    this.send({ type: 'round:autobus_complete', answers });
  }

  public castVote(answerKey: string, approve: boolean): void {
    this.send({ type: 'review:cast_vote', answerKey, approve });
  }

  public finalizeVoting(): void {
    this.send({ type: 'review:finalize_voting' });
  }

  public nextRound(): void {
    this.send({ type: 'room:next_round' });
  }

  public playAgain(): void {
    this.send({ type: 'room:play_again' });
  }

  public leaveRoom(): void {
    this.send({ type: 'room:leave' });
  }
}

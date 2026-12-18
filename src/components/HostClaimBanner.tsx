import React, { useEffect, useState } from 'react';
import { Crown, UserCheck } from 'lucide-react';
import type { PublicRoomState } from '../engine/types.ts';

const CLAIM_ELIGIBILITY_MS = 60_000;

interface HostClaimBannerProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  onClaimHost: () => void;
}

/**
 * Lightweight host-inactivity recovery banner shown ONLY to non-host players
 * when the current host appears disconnected or inactive for >= 60 seconds.
 */
export const HostClaimBanner: React.FC<HostClaimBannerProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  onClaimHost,
}) => {
  const isHost = room.hostId === currentPlayerId;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [claiming, setClaiming] = useState(false);

  const canClaimPhase =
    room.phase === 'lobby' || room.phase === 'reviewing' || room.phase === 'results';

  useEffect(() => {
    if (isHost || !canClaimPhase) return;
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(interval);
  }, [isHost, canClaimPhase, room.hostId, room.updatedAt]);

  useEffect(() => {
    setClaiming(false);
  }, [room.hostId]);

  if (isHost || !canClaimPhase) return null;

  const hostPlayer = room.players.find((p) => p.id === room.hostId);
  if (!hostPlayer) return null;

  const estimatedServerNow = nowMs + serverOffsetMs;
  const hostLastActivity = Math.max(hostPlayer.lastSeenAt || 0, 0);
  const idleMs = Math.max(0, estimatedServerNow - hostLastActivity);
  const isHostDisconnected = !hostPlayer.isOnline;
  const isClaimable = isHostDisconnected || idleMs >= CLAIM_ELIGIBILITY_MS;

  if (!isClaimable) return null;

  const handleClick = () => {
    if (claiming) return;
    setClaiming(true);
    onClaimHost();
    setTimeout(() => setClaiming(false), 1800);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="host-claim-banner"
      className="mb-4 rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm font-bold text-[#0F1D36]">
        <Crown className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
        <span>
          يبدو أن المضيف «{hostPlayer.name}» غير متصل حاليًا — يمكنك تولي الاستضافة لاستكمال اللعب.
        </span>
      </div>

      <button
        type="button"
        onClick={handleClick}
        disabled={claiming}
        className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#0F1D36] text-xs sm:text-sm font-extrabold whitespace-nowrap btn-tactile"
      >
        <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{claiming ? 'جارٍ تولي الاستضافة...' : 'تولي الاستضافة الآن'}</span>
      </button>
    </div>
  );
};

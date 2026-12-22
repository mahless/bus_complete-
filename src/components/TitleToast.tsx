import React from 'react';
import { Award, Trophy } from 'lucide-react';
import type { TitleUnlockAnnouncement } from '../engine/types.ts';

interface TitleToastProps {
  announcement: TitleUnlockAnnouncement | null;
}

/**
 * Compact, auto-dismissing notification for other players when someone unlocks a title tier.
 * Positioned just below the top header with pointer-events-none so it NEVER covers answer inputs.
 */
export const TitleToast: React.FC<TitleToastProps> = ({ announcement }) => {
  if (!announcement) return null;

  const isGold = announcement.newTier === 'gold';
  const isBronze = announcement.newTier === 'bronze';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="title-unlock-toast"
      className="pointer-events-none fixed top-[64px] left-1/2 -translate-x-1/2 z-[90] max-w-md w-[calc(100%-1.5rem)] flex justify-center animate-view-enter"
    >
      <div
        className={`inline-flex items-center gap-2.5 rounded-2xl px-4 py-2.5 shadow-lg border-2 ${
          isGold
            ? 'bg-amber-400 border-[#0F1D36] text-[#0F1D36]'
            : isBronze
              ? 'bg-orange-100 border-[#7C2D12] text-[#7C2D12]'
              : 'bg-slate-100 border-[#334155] text-[#0F1D36]'
        }`}
      >
        {isBronze ? (
          <Award className="w-5 h-5 shrink-0" aria-hidden="true" />
        ) : (
          <Trophy className="w-5 h-5 shrink-0" aria-hidden="true" />
        )}
        <span className="font-display text-xs sm:text-sm font-black leading-snug">
          {announcement.message}
        </span>
      </div>
    </div>
  );
};

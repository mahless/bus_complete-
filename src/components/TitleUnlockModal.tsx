import React from 'react';
import { Award, Sparkles, Trophy } from 'lucide-react';
import type { TitleUnlockRecord } from '../engine/titles.ts';

interface TitleUnlockModalProps {
  unlock: TitleUnlockRecord | null;
  onDismiss: () => void;
  onOpenTitles: () => void;
}

const TIER_VISUAL: Record<
  TitleUnlockRecord['newTier'],
  { bg: string; iconColor: string; ring: string; heading: string }
> = {
  bronze: {
    bg: 'from-orange-100 to-amber-200 border-[#7C2D12] shadow-[0_5px_0_#7C2D12]',
    iconColor: 'text-[#9A3412]',
    ring: 'bg-orange-50 text-[#9A3412]',
    heading: 'إنجاز برونزي جديد!',
  },
  silver: {
    bg: 'from-slate-100 to-slate-300 border-[#334155] shadow-[0_5px_0_#334155]',
    iconColor: 'text-[#334155]',
    ring: 'bg-slate-100 text-[#334155]',
    heading: 'إنجاز فضي رائع!',
  },
  gold: {
    bg: 'from-amber-200 via-yellow-300 to-amber-400 border-[#0F1D36] shadow-[0_5px_0_#0F1D36]',
    iconColor: 'text-[#78350F]',
    ring: 'bg-amber-100 text-[#92400E]',
    heading: 'إنجاز ذهبي أسطوري!',
  },
};

export const TitleUnlockModal: React.FC<TitleUnlockModalProps> = ({
  unlock,
  onDismiss,
  onOpenTitles,
}) => {
  if (!unlock) return null;

  const vis = TIER_VISUAL[unlock.newTier];

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-[#0F1D36]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="title-unlock-heading"
      data-testid="title-unlock-modal"
      onClick={onDismiss}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-white border-2 border-[#0F1D36] shadow-2xl p-6 text-center animate-view-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1D4ED8] mb-3">
          <Sparkles className="w-4 h-4 text-amber-500" aria-hidden="true" />
          <span>{vis.heading}</span>
        </div>

        <div className="flex justify-center my-3">
          <div
            className={`w-24 h-24 rounded-3xl border-2 bg-gradient-to-b flex items-center justify-center ${vis.bg}`}
          >
            {unlock.newTier === 'bronze' ? (
              <Award className={`w-12 h-12 ${vis.iconColor}`} aria-hidden="true" />
            ) : (
              <Trophy className={`w-12 h-12 ${vis.iconColor}`} aria-hidden="true" />
            )}
          </div>
        </div>

        <h2
          id="title-unlock-heading"
          className="font-display text-2xl font-black text-[#0F1D36] mt-2"
        >
          حصلت على لقب {unlock.titleName} {unlock.tierAdjective}
        </h2>
        <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
          مبارك! يمكنك الآن اختيار هذا اللقب من صفحة الألقاب ليظهر بجانب اسمك أمام جميع اللاعبين.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onOpenTitles}
            className="min-h-[44px] px-3 rounded-xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-bold text-sm btn-tactile cursor-pointer"
          >
            صفحة الألقاب
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D36] font-bold text-sm transition-colors cursor-pointer"
          >
            ممتاز!
          </button>
        </div>
      </div>
    </div>
  );
};

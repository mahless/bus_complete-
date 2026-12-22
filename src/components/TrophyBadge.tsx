import React from 'react';
import { Award, BookOpen, Dices, Shield, Trophy, Zap } from 'lucide-react';
import {
  TITLES_CONFIG,
  type TitleId,
  type TitleTier,
} from '../data/titlesConfig.ts';
import type { PlayerTitleBadge } from '../engine/types.ts';

interface TrophyBadgeProps {
  badge?: PlayerTitleBadge | null;
  playerName?: string;
  onClick?: () => void;
  showEquippedTitle?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

interface TitleTrophyFrameProps {
  badge?: PlayerTitleBadge | null;
  playerName?: string;
  onClick: () => void;
  className?: string;
}

const TITLE_ICONS: Record<TitleId, React.ComponentType<{ className?: string }>> = {
  fast: Zap,
  knowledge: BookOpen,
  bluffer: Dices,
};

const TIER_STYLES: Record<
  TitleTier,
  { container: string; icon: string; label: string }
> = {
  none: {
    container: 'bg-slate-100 border-slate-300 text-slate-400 hover:border-slate-400',
    icon: 'text-slate-400',
    label: 'لا توجد ألقاب بعد',
  },
  bronze: {
    container: 'bg-gradient-to-b from-orange-100 to-amber-200 border-[#7C2D12] text-[#9A3412] shadow-[0_2px_0_#7C2D12]',
    icon: 'text-[#B45309]',
    label: 'برونزي',
  },
  silver: {
    container: 'bg-gradient-to-b from-slate-100 to-slate-300 border-[#334155] text-[#334155] shadow-[0_2px_0_#334155]',
    icon: 'text-[#475569]',
    label: 'فضي',
  },
  gold: {
    container: 'bg-gradient-to-b from-amber-200 via-yellow-300 to-amber-400 border-[#0F1D36] text-[#78350F] shadow-[0_2px_0_#0F1D36]',
    icon: 'text-[#92400E]',
    label: 'ذهبي',
  },
};

const FRAME_TIER_STYLES: Record<
  TitleTier,
  {
    frame: string;
    divider: string;
    trophyIcon: string;
    iconWell: string;
    titleIcon: string;
  }
> = {
  none: {
    frame:
      'bg-gradient-to-b from-slate-50 to-slate-200 border-slate-500 shadow-[0_3px_0_#475569] hover:from-white hover:to-slate-200',
    divider: 'bg-slate-400/75',
    trophyIcon: 'text-slate-500 fill-slate-200',
    iconWell: 'bg-white/90 border-slate-300',
    titleIcon: 'text-slate-500 fill-slate-200',
  },
  bronze: {
    frame:
      'bg-gradient-to-b from-[#FED7AA] via-[#FDBA74] to-[#EA580C]/90 border-[#7C2D12] shadow-[0_3px_0_#7C2D12] hover:brightness-105',
    divider: 'bg-[#7C2D12]/35',
    trophyIcon: 'text-[#7C2D12] fill-[#F59E0B]',
    iconWell: 'bg-[#FFF7ED] border-[#C2410C]/50',
    titleIcon: 'text-[#9A3412] fill-[#FDBA74]',
  },
  silver: {
    frame:
      'bg-gradient-to-b from-[#FFFFFF] via-[#E2E8F0] to-[#94A3B8] border-[#1E293B] shadow-[0_3px_0_#1E293B] hover:brightness-105',
    divider: 'bg-[#1E293B]/25',
    trophyIcon: 'text-[#1E293B] fill-[#CBD5E1]',
    iconWell: 'bg-[#F8FAFC] border-[#475569]/50',
    titleIcon: 'text-[#1E293B] fill-[#CBD5E1]',
  },
  gold: {
    frame:
      'bg-gradient-to-b from-[#FEF08A] via-[#FACC15] to-[#F59E0B] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] hover:brightness-105',
    divider: 'bg-[#78350F]/30',
    trophyIcon: 'text-[#78350F] fill-[#FEF08A]',
    iconWell: 'bg-[#FFFBEB] border-[#B45309]/50',
    titleIcon: 'text-[#78350F] fill-[#FDE047]',
  },
};

const SIZE_CLASSES: Record<NonNullable<TrophyBadgeProps['size']>, { box: string; icon: string }> = {
  xs: { box: 'w-6 h-6 rounded-lg border', icon: 'w-3.5 h-3.5' },
  sm: { box: 'w-7 h-7 rounded-lg border-[1.5px]', icon: 'w-4 h-4' },
  md: { box: 'w-9 h-9 rounded-xl border-2', icon: 'w-5 h-5' },
  lg: { box: 'w-14 h-14 rounded-2xl border-2', icon: 'w-8 h-8' },
};

const EQUIPPED_TITLE_COLOR: Record<'bronze' | 'silver' | 'gold', string> = {
  bronze: 'text-[#9A3412]',
  silver: 'text-[#475569]',
  gold: 'text-[#B45309]',
};

/**
 * Unified Home-screen frame showing the equipped title icon (or starter shield)
 * alongside a clear, tier-colored trophy icon inside one clickable container.
 */
export const TitleTrophyFrame: React.FC<TitleTrophyFrameProps> = ({
  badge,
  playerName,
  onClick,
  className = '',
}) => {
  const highestTier: TitleTier = badge?.highestTier ?? 'none';
  const equippedTitleId = badge?.equippedTitleId ?? null;
  const equippedName = badge?.equippedTitleName ?? null;
  const equippedTier: TitleTier = badge?.equippedTitleTier ?? highestTier;

  const frameStyle = FRAME_TIER_STYLES[highestTier];
  const titleStyle = FRAME_TIER_STYLES[equippedTier];

  const TitleIcon = equippedTitleId
    ? TITLE_ICONS[equippedTitleId]
    : highestTier === 'none'
      ? Shield
      : Award;

  const detailsParts: string[] = [];
  if (equippedName) {
    detailsParts.push(`اللقب: ${equippedName} (${TITLES_CONFIG.tierLabels[equippedTier]})`);
  }
  detailsParts.push(
    highestTier === 'none'
      ? 'بدون ألقاب بعد'
      : `أعلى كأس: ${TITLES_CONFIG.tierLabels[highestTier]}`,
  );

  const ariaText = playerName
    ? `عرض ألقاب ${playerName} — ${detailsParts.join('، ')}`
    : `صفحة الألقاب — ${detailsParts.join('، ')}`;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={ariaText}
      title={ariaText}
      data-testid="player-trophy-btn"
      data-tier={highestTier}
      data-title-id={equippedTitleId ?? 'none'}
      data-title-tier={equippedTier}
      className={`shrink-0 inline-flex items-center gap-1.5 h-[46px] px-2 rounded-2xl border-2 transition-all active:translate-y-[1px] hover:-translate-y-[1px] cursor-pointer ${frameStyle.frame} ${className}`}
    >
      <span
        className={`inline-flex items-center justify-center w-7 h-7 rounded-xl border ${titleStyle.iconWell}`}
      >
        <TitleIcon
          className={`w-[17px] h-[17px] stroke-[2.25] ${titleStyle.titleIcon}`}
          aria-hidden="true"
        />
      </span>
      <span
        className={`w-[1.5px] h-5 rounded-full ${frameStyle.divider}`}
        aria-hidden="true"
      />
      <Trophy
        className={`w-[22px] h-[22px] stroke-[2.2] shrink-0 ${frameStyle.trophyIcon}`}
        aria-hidden="true"
      />
    </button>
  );
};

export const TrophyBadge: React.FC<TrophyBadgeProps> = ({
  badge,
  playerName,
  onClick,
  showEquippedTitle = false,
  size = 'sm',
  className = '',
}) => {
  const highestTier: TitleTier = badge?.highestTier ?? 'none';
  const style = TIER_STYLES[highestTier];
  const dims = SIZE_CLASSES[size];
  const equippedName = badge?.equippedTitleName ?? null;
  const equippedTier = badge?.equippedTitleTier ?? null;
  const ariaText = playerName
    ? `عرض ألقاب ${playerName} (${highestTier === 'none' ? 'بدون ألقاب' : `أعلى مستوى: ${TITLES_CONFIG.tierLabels[highestTier]}`})`
    : `صفحة الألقاب (${highestTier === 'none' ? 'بدون ألقاب' : TITLES_CONFIG.tierLabels[highestTier]})`;

  const iconNode =
    highestTier === 'none' ? (
      <Shield className={`${dims.icon} ${style.icon}`} aria-hidden="true" />
    ) : highestTier === 'bronze' ? (
      <Award className={`${dims.icon} ${style.icon}`} aria-hidden="true" />
    ) : (
      <Trophy className={`${dims.icon} ${style.icon}`} aria-hidden="true" />
    );

  const badgeButton = onClick ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={ariaText}
      title={ariaText}
      data-testid="player-trophy-btn"
      data-tier={highestTier}
      className={`shrink-0 inline-flex items-center justify-center transition-transform active:translate-y-[1px] hover:-translate-y-[1px] cursor-pointer ${dims.box} ${style.container}`}
    >
      {iconNode}
    </button>
  ) : (
    <span
      aria-label={ariaText}
      title={ariaText}
      data-tier={highestTier}
      className={`shrink-0 inline-flex items-center justify-center ${dims.box} ${style.container}`}
    >
      {iconNode}
    </span>
  );

  if (!showEquippedTitle || !equippedName) {
    return <span className={`inline-flex items-center shrink-0 ${className}`}>{badgeButton}</span>;
  }

  const titleColor = equippedTier ? EQUIPPED_TITLE_COLOR[equippedTier] : 'text-slate-600';

  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 max-w-full ${className}`}>
      {badgeButton}
      <span
        data-testid="player-equipped-title"
        className={`text-[11px] sm:text-xs font-extrabold truncate whitespace-nowrap ${titleColor}`}
      >
        «{equippedName}»
      </span>
    </span>
  );
};

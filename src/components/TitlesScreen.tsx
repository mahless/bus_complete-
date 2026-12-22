import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Dices,
  Lock,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  TITLE_BY_ID,
  TITLES_CONFIG,
  type TitleId,
  type TitleTier,
} from '../data/titlesConfig.ts';
import type { PublicTitleSummary } from '../engine/titles.ts';
import type { LocalMatchFeedback } from '../services/titlesLocal.ts';
import { TrophyBadge } from './TrophyBadge.tsx';

interface TitlesScreenProps {
  isOpen: boolean;
  isOwnProfile: boolean;
  targetName: string;
  summary: PublicTitleSummary | null;
  lastMatchFeedback?: LocalMatchFeedback | null;
  loading: boolean;
  equippingTitleId: TitleId | 'clear' | null;
  errorMessage: string | null;
  onClose: () => void;
  onEquipTitle: (titleId: TitleId | null) => void;
}

const TITLE_ICONS: Record<TitleId, React.ComponentType<{ className?: string }>> = {
  fast: Zap,
  knowledge: BookOpen,
  bluffer: Dices,
};

const TIER_CARD_ACCENT: Record<TitleTier, { ring: string; iconBg: string; bar: string; tierText: string }> = {
  none: {
    ring: 'border-slate-200 bg-white',
    iconBg: 'bg-slate-100 border-slate-300 text-slate-400',
    bar: 'bg-slate-300',
    tierText: 'text-slate-500',
  },
  bronze: {
    ring: 'border-[#9A3412]/50 bg-gradient-to-b from-orange-50/70 to-white',
    iconBg: 'bg-gradient-to-b from-orange-100 to-amber-200 border-[#7C2D12] text-[#9A3412] shadow-[0_3px_0_#7C2D12]',
    bar: 'bg-amber-600',
    tierText: 'text-[#9A3412]',
  },
  silver: {
    ring: 'border-[#475569]/50 bg-gradient-to-b from-slate-100/80 to-white',
    iconBg: 'bg-gradient-to-b from-slate-100 to-slate-300 border-[#334155] text-[#334155] shadow-[0_3px_0_#334155]',
    bar: 'bg-slate-500',
    tierText: 'text-[#334155]',
  },
  gold: {
    ring: 'border-[#0F1D36] bg-gradient-to-b from-amber-50/90 to-white',
    iconBg: 'bg-gradient-to-b from-amber-200 via-yellow-300 to-amber-400 border-[#0F1D36] text-[#78350F] shadow-[0_3px_0_#0F1D36]',
    bar: 'bg-amber-500',
    tierText: 'text-[#B45309]',
  },
};

export const TitlesScreen: React.FC<TitlesScreenProps> = ({
  isOpen,
  isOwnProfile,
  targetName,
  summary,
  lastMatchFeedback,
  loading,
  equippingTitleId,
  errorMessage,
  onClose,
  onEquipTitle,
}) => {
  if (!isOpen) return null;

  const badge = summary
    ? {
        highestTier: summary.highestTier,
        equippedTitleId: summary.equippedTitleId,
        equippedTitleName: summary.equippedTitleName,
        equippedTitleTier: summary.equippedTitleTier,
      }
    : null;

  const maxTiers = summary?.maxUnlockedTiers ?? TITLES_CONFIG.titles.length * TITLES_CONFIG.tierOrder.length;
  const unlockedTiers = summary?.totalUnlockedTiers ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-canvas-grid animate-view-enter"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titles-screen-heading"
      data-testid="titles-screen"
    >
      <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-5 sm:py-8">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <button
            type="button"
            onClick={onClose}
            data-testid="titles-back-btn"
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-white border-[1.5px] border-[#0F1D36]/20 hover:bg-slate-50 text-sm font-extrabold text-[#0F1D36] transition-colors cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>رجوع</span>
          </button>

          {isOwnProfile && summary?.equippedTitleId && (
            <button
              type="button"
              disabled={equippingTitleId !== null}
              onClick={() => onEquipTitle(null)}
              className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-white border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              إخفاء اللقب بجانب الاسم
            </button>
          )}
        </div>

        {/* Summary Header Card */}
        <section className="ticket-surface rounded-3xl p-5 sm:p-6 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <TrophyBadge badge={badge} size="lg" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-slate-500">
                {isOwnProfile ? 'صفحة ألقابك' : 'ألقاب اللاعب'}
              </p>
              <h1
                id="titles-screen-heading"
                className="font-display text-2xl sm:text-3xl font-black text-[#0F1D36] truncate"
              >
                {targetName || 'لاعب'}
              </h1>
              <p className="mt-1 text-xs sm:text-sm font-bold text-slate-600">
                اللقب الظاهر:{' '}
                <span className="text-[#0F1D36]">
                  {summary?.equippedTitleName ? `«${summary.equippedTitleName}»` : 'لا يوجد لقب مختار'}
                </span>
              </p>
            </div>
          </div>

          <div className="shrink-0 sm:text-left border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
            {isOwnProfile ? (
              <>
                <p className="text-xs font-bold text-slate-500">المستويات المفتوحة</p>
                <p dir="ltr" className="inline-block font-mono-num text-2xl sm:text-3xl font-black text-[#1D4ED8] leading-tight">
                  {unlockedTiers} / {maxTiers}
                </p>
                <p className="text-xs font-bold text-slate-500">
                  أعلى مستوى: {TITLES_CONFIG.tierLabels[summary?.highestTier ?? 'none']}
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-bold text-slate-500">أعلى مستوى</p>
                <p className="text-xl sm:text-2xl font-black text-[#1D4ED8] leading-tight">
                  {TITLES_CONFIG.tierLabels[summary?.highestTier ?? 'none']}
                </p>
              </>
            )}
          </div>
        </section>

        {/* Last Match Feedback (explains honestly why last match counted or didn't) */}
        {isOwnProfile && lastMatchFeedback && (
          <section
            role="status"
            data-testid="titles-last-match-feedback"
            className={`rounded-2xl border px-4 py-3 mb-5 text-xs sm:text-sm font-bold leading-relaxed ${
              lastMatchFeedback.eligible && lastMatchFeedback.qualifiedTitleIds.length > 0
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50/80 border-amber-300 text-amber-950'
            }`}
          >
            {lastMatchFeedback.eligible && lastMatchFeedback.qualifiedTitleIds.length > 0 ? (
              <p>
                تم احتساب آخر مباراة ضمن:{' '}
                {lastMatchFeedback.qualifiedTitleIds
                  .map((id) => TITLE_BY_ID[id].name)
                  .join('، ')}
              </p>
            ) : !lastMatchFeedback.eligible && lastMatchFeedback.reason === 'too_few_players' ? (
              <p>
                آخر مباراة ({lastMatchFeedback.playerCount}{' '}
                {lastMatchFeedback.playerCount === 1 ? 'لاعب' : 'لاعبين'}) لم تُحتسب لأن الألقاب تتطلب{' '}
                {TITLES_CONFIG.minPlayersPerMatch} لاعبين على الأقل.
              </p>
            ) : !lastMatchFeedback.eligible && lastMatchFeedback.reason === 'incomplete_rounds' ? (
              <p>آخر مباراة لم تُحتسب لأنها لم تكتمل حتى النهاية.</p>
            ) : (
              <div>
                <p>آخر مباراة كانت مكتملة ومؤهلة، لكنها لم تحقق شرط أي لقب:</p>
                <p className="mt-1 text-[11px] sm:text-xs font-bold opacity-85">
                  صحيحة وفريدة: <span dir="ltr" className="inline-block font-mono-num">{lastMatchFeedback.uniquePercent}%</span>
                  {' · '}
                  خاطئة: <span dir="ltr" className="inline-block font-mono-num">{lastMatchFeedback.wrongPercent}%</span>
                  {' · '}
                  فارغة: <span className="font-mono-num">{lastMatchFeedback.emptySlots}</span>
                  {' · '}
                  أوتوبيس: <span dir="ltr" className="inline-block font-mono-num">{lastMatchFeedback.autobusPressedRounds} / {lastMatchFeedback.totalRounds}</span>
                  {' · '}
                  {lastMatchFeedback.isWinner ? 'فوز' : 'بدون فوز'}
                </p>
              </div>
            )}
          </section>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mb-5 rounded-2xl bg-red-50 border border-red-300 px-4 py-3 text-sm font-bold text-red-800"
          >
            {errorMessage}
          </div>
        )}

        {!isOwnProfile ? (
          <div className="ticket-surface rounded-3xl p-6 text-center text-sm font-bold text-slate-600 leading-relaxed">
            تُحفظ تفاصيل التقدم لكل لقب محليًا على جهاز اللاعب، ويظهر هنا أعلى مستوى وصل إليه ولقبه المختار داخل الغرفة.
          </div>
        ) : loading && !summary ? (
          <div className="ticket-surface rounded-3xl p-10 text-center text-sm font-bold text-slate-500">
            جارٍ تحميل الألقاب...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {TITLES_CONFIG.titles.map((def) => {
              const entry = summary?.entries.find((e) => e.titleId === def.id);
              const tier: TitleTier = entry?.tier ?? 'none';
              const count = entry?.qualifyingCount ?? 0;
              const nextTier = entry?.nextTier ?? 'bronze';
              const nextTarget = entry?.nextTarget ?? def.thresholds.bronze;
              const ratioPct = Math.round((entry?.progressRatio ?? 0) * 100);
              const isUnlocked = tier !== 'none';
              const isEquipped = summary?.equippedTitleId === def.id;
              const isBusy = equippingTitleId === def.id;
              const accent = TIER_CARD_ACCENT[tier];
              const Icon = TITLE_ICONS[def.id];

              return (
                <article
                  key={def.id}
                  data-testid={`title-card-${def.id}`}
                  className={`rounded-3xl border-2 p-5 flex flex-col justify-between gap-4 shadow-[0_3px_0_rgba(15,29,54,0.08)] transition-colors ${accent.ring}`}
                >
                  <div>
                    {/* Header: Icon + Title + Tier */}
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={`w-14 h-14 rounded-2xl border-2 flex items-center justify-center shrink-0 ${accent.iconBg}`}
                      >
                        <Icon className="w-7 h-7" aria-hidden="true" />
                      </div>
                      <div className="text-left">
                        <span className={`text-xs font-extrabold ${accent.tierText}`}>
                          {TITLES_CONFIG.tierLabels[tier]}
                        </span>
                        {tier === 'gold' && (
                          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-bold text-[#92400E]">
                            <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>مكتمل</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <h2 className="mt-3.5 font-display text-xl font-black text-[#0F1D36]">
                      {def.name}
                    </h2>
                    <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {def.ruleSummary}
                    </p>
                  </div>

                  {/* Progress toward next tier */}
                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-slate-500">
                        {tier === 'gold'
                          ? 'تم الوصول لأعلى مستوى'
                          : `نحو ${TITLES_CONFIG.tierLabels[nextTier]}`}
                      </span>
                      <span dir="ltr" className="inline-block font-mono-num text-[#0F1D36]">
                        {count} / {nextTarget}
                      </span>
                    </div>

                    <div
                      className="h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden"
                      role="progressbar"
                      aria-valuenow={ratioPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`التقدم في لقب ${def.name}`}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${accent.bar}`}
                        style={{ width: `${ratioPct}%` }}
                      />
                    </div>

                    {/* Tier Milestones */}
                    <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] font-bold">
                      {TITLES_CONFIG.tierOrder.map((t) => {
                        const reached =
                          TITLES_CONFIG.tierRank[tier] >= TITLES_CONFIG.tierRank[t];
                        return (
                          <div
                            key={t}
                            className={`py-1 rounded-lg border ${
                              reached
                                ? 'bg-amber-50 border-amber-400/70 text-[#0F1D36]'
                                : 'bg-slate-50 border-slate-200 text-slate-400'
                            }`}
                          >
                            <div>{TITLES_CONFIG.tierLabels[t]}</div>
                            <div className="font-mono-num text-[10px]">
                              {TITLE_BY_ID[def.id].thresholds[t]}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Equip Action (own profile only) */}
                    {isOwnProfile && (
                      <div className="pt-1">
                        {isUnlocked ? (
                          <button
                            type="button"
                            disabled={isEquipped || equippingTitleId !== null}
                            onClick={() => onEquipTitle(def.id)}
                            data-testid={`equip-title-${def.id}`}
                            className={`w-full min-h-[42px] rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-default ${
                              isEquipped
                                ? 'bg-emerald-600 text-white border border-emerald-700'
                                : 'bg-[#1D4ED8] hover:bg-[#163A9E] text-white btn-tactile'
                            }`}
                          >
                            {isEquipped ? (
                              <>
                                <Check className="w-4 h-4" aria-hidden="true" />
                                <span>اللقب المختار حاليًا</span>
                              </>
                            ) : isBusy ? (
                              <span>جارٍ التحديث...</span>
                            ) : (
                              <span>اختيار هذا اللقب</span>
                            )}
                          </button>
                        ) : (
                          <div className="w-full min-h-[42px] rounded-xl bg-slate-100 border border-slate-200 text-slate-400 text-xs font-bold flex items-center justify-center gap-1.5">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>يُفتح عند {def.thresholds.bronze} مباريات مؤهلة</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Concise Rules Footer */}
        <p className="mt-6 text-center text-xs text-slate-500 leading-relaxed">
          تُحفظ الألقاب محليًا على هذا الجهاز للمباريات المكتملة التي تضم{' '}
          {TITLES_CONFIG.minPlayersPerMatch} لاعبين على الأقل وبشكل تراكمي دون اشتراط التتابع.
          النسب تُحسب من كل خانات المباراة والخانة الفارغة ليست صحيحة. قد تُحذف عند مسح بيانات المتصفح أو إزالة التطبيق.
        </p>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Brain, Copy, Dices, Moon, Sparkles, Zap } from 'lucide-react';
import { MATCH_TITLES_META } from '../engine/matchTitles.ts';
import type { MatchTitleId, MatchTitlesSummary } from '../engine/types.ts';
import { PlayerAvatar } from './Avatars.tsx';

interface MatchTitlesScreenProps {
  matchTitles: MatchTitlesSummary;
  currentPlayerId: string;
  onContinue: () => void;
}

const LEGACY_KNOWLEDGE_META = {
  name: 'دماغ الجوكر',
};

function getTitleVisuals(id: string) {
  switch (id as MatchTitleId) {
    case 'fast':
      return {
        icon: Zap,
        iconBg: 'bg-amber-400 text-[#0F1D36]',
        accentText: 'text-amber-700',
        softBg: 'bg-amber-50/70',
        border: 'border-amber-300',
      };
    case 'joker':
      return {
        icon: Brain,
        iconBg: 'bg-[#1D4ED8] text-white',
        accentText: 'text-[#1D4ED8]',
        softBg: 'bg-blue-50/70',
        border: 'border-blue-300',
      };
    case 'bluffer':
      return {
        icon: Dices,
        iconBg: 'bg-rose-500 text-white',
        accentText: 'text-rose-700',
        softBg: 'bg-rose-50/70',
        border: 'border-rose-300',
      };
    case 'carbon':
      return {
        icon: Copy,
        iconBg: 'bg-teal-500 text-white',
        accentText: 'text-teal-700',
        softBg: 'bg-teal-50/70',
        border: 'border-teal-300',
      };
    case 'sleepy':
      return {
        icon: Moon,
        iconBg: 'bg-indigo-500 text-white',
        accentText: 'text-indigo-700',
        softBg: 'bg-indigo-50/70',
        border: 'border-indigo-300',
      };
    default:
      return {
        icon: Brain,
        iconBg: 'bg-[#1D4ED8] text-white',
        accentText: 'text-[#1D4ED8]',
        softBg: 'bg-blue-50/70',
        border: 'border-blue-300',
      };
  }
}

export const MatchTitlesScreen: React.FC<MatchTitlesScreenProps> = ({
  matchTitles,
  currentPlayerId,
  onContinue,
}) => {
  const [revealedCount, setRevealedCount] = useState(0);

  useEffect(() => {
    setRevealedCount(0);
    const t1 = window.setTimeout(() => setRevealedCount(1), 220);
    const t2 = window.setTimeout(() => setRevealedCount(2), 950);
    const t3 = window.setTimeout(() => setRevealedCount(3), 1680);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [matchTitles.matchId]);

  const displayedTitles = matchTitles.titles.slice(0, 3);
  const iWonAny = displayedTitles.some((t) =>
    t.winners.some((w) => w.playerId === currentPlayerId),
  );

  return (
    <div
      className="mx-auto w-full max-w-3xl px-3 sm:px-6 py-5 sm:py-8 animate-view-enter"
      data-testid="match-titles-screen"
    >
      {/* Header Banner */}
      <section className="rounded-3xl bg-[#0F1D36] text-white border-2 border-[#0F1D36] shadow-[0_8px_0_rgba(15,29,54,0.16)] p-5 sm:p-7 text-center mb-5 sm:mb-6">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-400 text-[#0F1D36] flex items-center justify-center mb-3 shadow-sm">
          <Sparkles className="w-7 h-7" aria-hidden="true" />
        </div>
        <h1 className="font-display text-2xl sm:text-4xl font-black tracking-tight">
          ألقاب المباراة
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm font-bold text-white/75">
          ملخص {matchTitles.totalRounds} جولات · {matchTitles.playerCount} لاعبين · بدون تأثير على النقاط
        </p>
        {iWonAny && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-400 text-[#0F1D36] px-3.5 py-1 text-xs sm:text-sm font-black">
            مبروك! حصلت على لقب في هذه المباراة
          </p>
        )}
      </section>

      {/* 3 Sequential Dynamic Title Cards */}
      <div className="flex flex-col gap-3.5 sm:gap-4 mb-6">
        {displayedTitles.map((result, idx) => {
          const id = result.id;
          const meta =
            MATCH_TITLES_META[id as MatchTitleId] ??
            LEGACY_KNOWLEDGE_META;
          const visuals = getTitleVisuals(id);
          const Icon = visuals.icon;
          const isRevealed = revealedCount > idx;
          const isMyWin = result.winners.some((w) => w.playerId === currentPlayerId);
          const hasTie = result.winners.length > 1;

          return (
            <article
              key={`${id}-${idx}`}
              data-testid={`match-title-card-${id}`}
              data-revealed={isRevealed ? 'true' : 'false'}
              data-is-my-win={isMyWin ? 'true' : 'false'}
              className={`rounded-3xl border-2 p-3.5 sm:p-5 transition-all duration-500 ${
                !isRevealed
                  ? 'opacity-0 translate-y-4 scale-95 border-slate-200 bg-white/70 pointer-events-none'
                  : isMyWin
                    ? 'opacity-100 translate-y-0 scale-100 border-[#1D4ED8] bg-gradient-to-l from-blue-50 via-white to-white ring-4 ring-[#1D4ED8]/25 shadow-[0_10px_28px_-8px_rgba(29,78,216,0.4)]'
                    : 'opacity-100 translate-y-0 scale-100 border-[#0F1D36]/15 bg-white shadow-[0_6px_0_rgba(15,29,54,0.08)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 sm:gap-4">
                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <span
                    className={`w-10 h-10 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border-2 border-[#0F1D36]/15 ${visuals.iconBg}`}
                  >
                    <Icon className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                  </span>
                  <h2 className="font-display text-[15px] sm:text-xl font-black text-[#0F1D36] leading-tight whitespace-nowrap">
                    {meta.name}
                  </h2>
                </div>

                <div className="min-w-0 flex-1 flex flex-col items-end">
                  {result.winners.length === 0 ? (
                    <div
                      className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 px-3 sm:px-4 py-2 sm:py-2.5 text-center max-w-full"
                      data-testid={`match-title-empty-${id}`}
                    >
                      <p className="font-display text-xs sm:text-sm font-extrabold text-slate-500 whitespace-nowrap">
                        لا أحد هذه المرة
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-end gap-2 max-w-full">
                      {hasTie && (
                        <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-600">
                          تعادل — يتشاركون اللقب
                        </p>
                      )}
                      {result.winners.map((winner) => {
                        const isMe = winner.playerId === currentPlayerId;
                        return (
                          <div
                            key={winner.playerId}
                            className={`rounded-2xl border-2 px-2.5 sm:px-3.5 py-2 flex items-center gap-2 sm:gap-2.5 max-w-full ${
                              isMe
                                ? 'bg-[#1D4ED8]/10 border-[#1D4ED8]'
                                : `${visuals.softBg} ${visuals.border}`
                            }`}
                          >
                            <PlayerAvatar avatarId={winner.avatarId} size={34} />
                            <div className="min-w-0 text-right">
                              <p className="font-display text-sm sm:text-base font-black text-[#0F1D36] truncate leading-tight">
                                {winner.playerName}
                                {isMe && (
                                  <span className="mr-1 text-[10px] sm:text-[11px] font-extrabold text-[#1D4ED8]">
                                    (أنت)
                                  </span>
                                )}
                              </p>
                              <p className={`text-[11px] sm:text-xs font-extrabold leading-tight mt-0.5 ${isMe ? 'text-[#1D4ED8]' : visuals.accentText}`}>
                                {winner.metricLabel}
                              </p>
                              {winner.secondaryLabel && (
                                <p className="text-[10px] sm:text-[11px] font-bold text-slate-600 leading-tight mt-0.5">
                                  {winner.secondaryLabel}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {isMyWin && (
                <div className="mt-2 pt-2 border-t border-blue-100 flex justify-end">
                  <span className="shrink-0 rounded-lg bg-[#1D4ED8] text-white px-2.5 py-0.5 text-[10px] sm:text-[11px] font-black shadow-sm whitespace-nowrap">
                    لقبك أنت!
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Independent Continue Button */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onContinue}
          data-testid="match-titles-continue"
          className="w-full sm:w-auto min-w-[220px] min-h-[52px] px-8 rounded-2xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-black text-base inline-flex items-center justify-center gap-2 shadow-[0_6px_0_#0F1D36] btn-tactile"
        >
          <span>متابعة</span>
          <ArrowLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

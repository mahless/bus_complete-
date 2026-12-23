import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Dices, Sparkles, Zap } from 'lucide-react';
import { MATCH_TITLES_META } from '../engine/matchTitles.ts';
import type { MatchTitleId, MatchTitlesSummary } from '../engine/types.ts';
import { PlayerAvatar } from './Avatars.tsx';

interface MatchTitlesScreenProps {
  matchTitles: MatchTitlesSummary;
  currentPlayerId: string;
  onContinue: () => void;
}

const TITLE_ORDER: MatchTitleId[] = ['fast', 'knowledge', 'bluffer'];

function getTitleVisuals(id: MatchTitleId) {
  switch (id) {
    case 'fast':
      return {
        icon: Zap,
        iconBg: 'bg-amber-400 text-[#0F1D36]',
        accentText: 'text-amber-700',
        softBg: 'bg-amber-50/70',
        border: 'border-amber-300',
        winnerPillBg: 'bg-amber-100/90 border-amber-300',
      };
    case 'knowledge':
      return {
        icon: BookOpen,
        iconBg: 'bg-[#1D4ED8] text-white',
        accentText: 'text-[#1D4ED8]',
        softBg: 'bg-blue-50/70',
        border: 'border-blue-300',
        winnerPillBg: 'bg-blue-100/80 border-blue-300',
      };
    case 'bluffer':
      return {
        icon: Dices,
        iconBg: 'bg-rose-500 text-white',
        accentText: 'text-rose-700',
        softBg: 'bg-rose-50/70',
        border: 'border-rose-300',
        winnerPillBg: 'bg-rose-100/80 border-rose-300',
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

  const titleById = new Map(matchTitles.titles.map((t) => [t.id, t]));
  const iWonAny = matchTitles.titles.some((t) =>
    t.winners.some((w) => w.playerId === currentPlayerId),
  );

  return (
    <div
      className="mx-auto w-full max-w-4xl px-3 sm:px-6 py-5 sm:py-8 animate-view-enter"
      data-testid="match-titles-screen"
    >
      {/* Header Banner */}
      <section className="rounded-3xl bg-[#0F1D36] text-white border-2 border-[#0F1D36] shadow-[0_8px_0_rgba(15,29,54,0.16)] p-5 sm:p-7 text-center mb-6">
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

      {/* 3 Sequential Title Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 mb-6">
        {TITLE_ORDER.map((id, idx) => {
          const meta = MATCH_TITLES_META[id];
          const result = titleById.get(id) ?? { id, winners: [] };
          const visuals = getTitleVisuals(id);
          const Icon = visuals.icon;
          const isRevealed = revealedCount > idx;
          const isMyWin = result.winners.some((w) => w.playerId === currentPlayerId);
          const hasTie = result.winners.length > 1;

          return (
            <article
              key={id}
              data-testid={`match-title-card-${id}`}
              data-revealed={isRevealed ? 'true' : 'false'}
              data-is-my-win={isMyWin ? 'true' : 'false'}
              className={`rounded-3xl border-2 p-5 transition-all duration-500 flex flex-col justify-between min-h-[250px] ${
                !isRevealed
                  ? 'opacity-0 translate-y-4 scale-95 border-slate-200 bg-white/70 pointer-events-none'
                  : isMyWin
                    ? 'opacity-100 translate-y-0 scale-100 border-[#1D4ED8] bg-gradient-to-b from-blue-50 via-white to-white ring-4 ring-[#1D4ED8]/25 shadow-[0_10px_28px_-8px_rgba(29,78,216,0.4)]'
                    : 'opacity-100 translate-y-0 scale-100 border-[#0F1D36]/15 bg-white shadow-[0_6px_0_rgba(15,29,54,0.08)]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <span
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border-2 border-[#0F1D36]/15 ${visuals.iconBg}`}
                  >
                    <Icon className="w-6 h-6" aria-hidden="true" />
                  </span>
                  {isMyWin && (
                    <span className="rounded-xl bg-[#1D4ED8] text-white px-2.5 py-1 text-[11px] font-black shadow-sm">
                      لقبك أنت!
                    </span>
                  )}
                </div>

                <h2 className="font-display text-xl sm:text-2xl font-black text-[#0F1D36]">
                  {meta.name}
                </h2>
                <p className="mt-1 text-[11px] sm:text-xs font-semibold text-slate-500 leading-relaxed">
                  {meta.criterion}
                </p>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100">
                {result.winners.length === 0 ? (
                  <div
                    className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 px-3 py-4 text-center"
                    data-testid={`match-title-empty-${id}`}
                  >
                    <p className="font-display text-base font-extrabold text-slate-500">
                      لا أحد هذه المرة
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {hasTie && (
                      <p className="text-[11px] font-extrabold text-slate-600 text-center">
                        تعادل — يتشاركون اللقب
                      </p>
                    )}
                    {result.winners.map((winner) => {
                      const isMe = winner.playerId === currentPlayerId;
                      return (
                        <div
                          key={winner.playerId}
                          className={`rounded-2xl border-2 px-3 py-2.5 flex items-center gap-2.5 ${
                            isMe
                              ? 'bg-[#1D4ED8]/10 border-[#1D4ED8]'
                              : `${visuals.softBg} ${visuals.border}`
                          }`}
                        >
                          <PlayerAvatar avatarId={winner.avatarId} size={40} />
                          <div className="min-w-0 flex-1">
                            <p className="font-display text-base font-black text-[#0F1D36] truncate">
                              {winner.playerName}
                              {isMe && (
                                <span className="mr-1.5 text-[11px] font-extrabold text-[#1D4ED8]">
                                  (أنت)
                                </span>
                              )}
                            </p>
                            <p className={`text-xs font-extrabold ${isMe ? 'text-[#1D4ED8]' : visuals.accentText}`}>
                              {winner.metricLabel}
                            </p>
                            {winner.secondaryLabel && (
                              <p className="text-[10px] sm:text-[11px] font-bold text-slate-600 mt-0.5">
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

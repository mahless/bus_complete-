import React, { useMemo } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Crown,
  LogOut,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import { QUESTION_CATEGORY_LABEL_MAP } from '../data/questions/types.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { makeAnswerKey } from '../engine/voting.ts';
import { PlayerAvatar } from './Avatars.tsx';
import { HostClaimBanner } from './HostClaimBanner.tsx';

interface ResultsScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  onNextRound: () => void;
  onPlayAgain: () => void;
  onClaimHost: () => void;
  onLeaveRoom: () => void;
  onOpenMatchTitles?: () => void;
}

const CONFETTI_SPECS = [
  { right: '8%', color: '#FBBF24', delay: '0ms', x: '18px', rot: '220deg' },
  { right: '18%', color: '#1D4ED8', delay: '80ms', x: '-14px', rot: '310deg' },
  { right: '30%', color: '#FFFFFF', delay: '40ms', x: '22px', rot: '180deg' },
  { right: '42%', color: '#F59E0B', delay: '120ms', x: '-20px', rot: '260deg' },
  { right: '54%', color: '#93C5FD', delay: '60ms', x: '12px', rot: '290deg' },
  { right: '66%', color: '#FBBF24', delay: '140ms', x: '-18px', rot: '240deg' },
  { right: '78%', color: '#1D4ED8', delay: '30ms', x: '16px', rot: '340deg' },
  { right: '88%', color: '#FFFFFF', delay: '100ms', x: '-22px', rot: '210deg' },
  { right: '24%', color: '#FBBF24', delay: '180ms', x: '24px', rot: '280deg' },
  { right: '72%', color: '#F59E0B', delay: '160ms', x: '-16px', rot: '200deg' },
];

export const ResultsScreen: React.FC<ResultsScreenProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  onNextRound,
  onPlayAgain,
  onClaimHost,
  onLeaveRoom,
  onOpenMatchTitles,
}) => {
  const isHost = room.hostId === currentPlayerId;
  const isFinished = room.phase === 'finished';
  const latestRound = room.completedRounds[room.completedRounds.length - 1] ?? null;

  const standings = useMemo(() => {
    return [...room.players].sort((a, b) => b.totalScore - a.totalScore);
  }, [room.players]);

  const winner = standings[0] ?? null;
  const second = standings[1] ?? null;
  const third = standings[2] ?? null;

  const roundSummaryByPlayer = useMemo(() => {
    const map = new Map<string, { roundPoints: number; uniqueCount: number; duplicateCount: number }>();
    if (latestRound) {
      for (const s of latestRound.playerSummaries) {
        map.set(s.playerId, {
          roundPoints: s.roundPoints,
          uniqueCount: s.uniqueCount,
          duplicateCount: s.duplicateCount,
        });
      }
    }
    return map;
  }, [latestRound]);

  // Podium display order (RTL visual: 2nd on right, 1st elevated center, 3rd on left)
  const podiumSlots = isFinished
    ? [
        second ? { player: second, rank: 2, barHeight: 'h-20 sm:h-24', barBg: 'bg-[#DBEAFE]', badgeBg: 'bg-white text-[#1D4ED8]' } : null,
        winner ? { player: winner, rank: 1, barHeight: 'h-28 sm:h-36', barBg: 'bg-[#FBBF24]', badgeBg: 'bg-[#0F1D36] text-[#FBBF24]' } : null,
        third ? { player: third, rank: 3, barHeight: 'h-16 sm:h-20', barBg: 'bg-[#EFF6FF]', badgeBg: 'bg-[#1D4ED8] text-white' } : null,
      ].filter((x): x is NonNullable<typeof x> => Boolean(x))
    : [];

  return (
    <div className="mx-auto w-full max-w-5xl px-3.5 sm:px-6 py-4 sm:py-8 animate-view-enter">
      {/* Host Inactivity Recovery Banner for Non-Hosts */}
      <HostClaimBanner
        room={room}
        currentPlayerId={currentPlayerId}
        serverOffsetMs={serverOffsetMs}
        onClaimHost={onClaimHost}
      />

      {/* Winner Celebration & Podium (final phase) OR Round Header Card */}
      <section
        className={`relative overflow-hidden rounded-3xl p-4 sm:p-6 mb-5 border-[3px] border-[#0F1D36] shadow-[0_6px_0_#0F1D36] ${
          isFinished ? 'bg-[#1D4ED8] text-white' : 'bg-white text-[#0F1D36]'
        }`}
      >
        {/* Brief 1-shot celebratory confetti (respects prefers-reduced-motion) */}
        {isFinished && winner && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            {CONFETTI_SPECS.map((c, idx) => (
              <span
                key={idx}
                className="confetti-piece"
                style={
                  {
                    right: c.right,
                    backgroundColor: c.color,
                    animationDelay: c.delay,
                    '--cf-x': c.x,
                    '--cf-rot': c.rot,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        )}

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-5">
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            <span
              className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shrink-0 border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] ${
                isFinished ? 'bg-[#FBBF24] text-[#0F1D36]' : 'bg-[#EFF6FF] text-[#1D4ED8]'
              }`}
            >
              <Trophy className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.4]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className={`text-xs sm:text-sm font-extrabold ${isFinished ? 'text-[#DBEAFE]' : 'text-[#1D4ED8]'}`}>
                {isFinished
                  ? `الترتيب النهائي (${room.completedRounds.length} جولات)`
                  : `نتائج الجولة ${latestRound?.roundNumber ?? 1} من ${room.settings.totalRounds} · حرف «${latestRound?.letter ?? ''}»`}
              </p>
              <h1
                className={`font-display text-xl sm:text-3xl font-extrabold mt-0.5 leading-tight ${
                  isFinished ? 'text-[#FBBF24] game-wordmark-shadow' : 'text-[#0F1D36]'
                }`}
              >
                {isFinished && winner
                  ? `البطل: ${winner.name} (${winner.totalScore} نقطة)`
                  : 'لوحة الترتيب بعد الجولة'}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isFinished && room.matchTitles?.eligible && onOpenMatchTitles && (
              <button
                type="button"
                onClick={onOpenMatchTitles}
                data-testid="reopen-match-titles"
                className="min-h-[46px] px-4 rounded-2xl game-btn game-btn-white font-display font-extrabold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                <span>ألقاب المباراة</span>
              </button>
            )}
            {isFinished ? (
              isHost && (
                <button
                  type="button"
                  onClick={onPlayAgain}
                  className="flex-1 sm:flex-none min-h-[48px] px-5 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4 stroke-[2.6] shrink-0" aria-hidden="true" />
                  <span>إعادة اللعب</span>
                </button>
              )
            ) : isHost ? (
              <button
                type="button"
                onClick={onNextRound}
                className="flex-1 sm:flex-none min-h-[50px] px-6 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>بدء الجولة التالية</span>
                <ArrowLeft className="w-4 h-4 stroke-[2.8] shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <span className="flex-1 sm:flex-none rounded-xl bg-[#EFF6FF] border-2 border-[#0F1D36]/20 px-3 py-2 text-xs sm:text-sm font-extrabold text-[#1D4ED8]">
                بانتظار المضيف لبدء الجولة التالية...
              </span>
            )}

            <button
              type="button"
              onClick={onLeaveRoom}
              className="shrink-0 min-h-[46px] px-3.5 sm:px-4 rounded-2xl game-btn bg-white text-[#0F1D36] hover:bg-[#EFF6FF] text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0 text-[#163A9E]" aria-hidden="true" />
              <span>مغادرة</span>
            </button>
          </div>
        </div>

        {/* Winner Podium inside final standings */}
        {isFinished && podiumSlots.length > 0 && (
          <div
            data-testid="winner-podium"
            className="relative z-10 mt-6 pt-5 border-t-2 border-dashed border-white/25 flex items-end justify-center gap-2.5 sm:gap-5 max-w-xl mx-auto"
          >
            {podiumSlots.map((slot) => (
              <div
                key={slot.player.id}
                className={`flex flex-col items-center min-w-0 ${
                  slot.rank === 1 ? 'flex-[1.25]' : 'flex-1'
                }`}
              >
                {slot.rank === 1 && (
                  <Crown
                    className="w-7 h-7 sm:w-8 sm:h-8 text-[#FBBF24] fill-[#FBBF24] mb-1 animate-pop-in"
                    aria-hidden="true"
                  />
                )}
                <div className="mb-1.5 animate-pop-in">
                  <PlayerAvatar
                    avatarId={slot.player.avatarId}
                    size={slot.rank === 1 ? 58 : 44}
                  />
                </div>
                <p className="font-display font-extrabold text-xs sm:text-sm text-white truncate max-w-full text-center px-1">
                  {slot.player.name}
                </p>
                <p className="font-mono-num text-xs sm:text-sm font-extrabold text-[#FBBF24] mb-2">
                  {slot.player.totalScore} نقطة
                </p>
                <div
                  className={`w-full ${slot.barHeight} ${slot.barBg} rounded-t-2xl border-[2.5px] border-b-0 border-[#0F1D36] flex items-start justify-center pt-2.5 animate-podium-rise`}
                >
                  <span
                    className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl border-2 border-[#0F1D36] font-mono-num font-extrabold text-base sm:text-lg flex items-center justify-center ${slot.badgeBg}`}
                  >
                    {slot.rank}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Cumulative Leaderboard */}
      <section className="game-card rounded-3xl p-4 sm:p-6 mb-5">
        <h2 className="font-display text-lg font-extrabold text-[#0F1D36] mb-3.5 pb-2.5 border-b-2 border-[#DBEAFE]">
          الترتيب العام للاعبين
        </h2>
        <ol className="space-y-2.5" data-testid="results-leaderboard">
          {standings.map((player, idx) => {
            const roundInfo = roundSummaryByPlayer.get(player.id);
            const isMe = player.id === currentPlayerId;
            return (
              <li
                key={player.id}
                className={`rounded-2xl border-2 border-[#0F1D36] p-3 flex items-center justify-between gap-3 ${
                  idx === 0
                    ? 'bg-[#FEF3C7] shadow-[0_3px_0_#0F1D36]'
                    : isMe
                      ? 'bg-[#EFF6FF] shadow-[0_2px_0_#1D4ED8]'
                      : 'bg-white shadow-[0_2px_0_rgba(15,29,54,0.12)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl font-mono-num text-sm font-extrabold flex items-center justify-center shrink-0 border-2 border-[#0F1D36] ${
                      idx === 0
                        ? 'bg-[#FBBF24] text-[#0F1D36]'
                        : idx === 1
                          ? 'bg-[#DBEAFE] text-[#1D4ED8]'
                          : 'bg-[#EFF6FF] text-[#0F1D36]'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <PlayerAvatar avatarId={player.avatarId} size={42} />
                  <div className="min-w-0">
                    <p className="font-display font-extrabold text-sm sm:text-base text-[#0F1D36] truncate flex items-center gap-1.5 flex-wrap">
                      <span>{player.name}</span>
                      {idx === 0 && <Crown className="w-4 h-4 text-[#D97706] fill-[#FBBF24] shrink-0" aria-hidden="true" />}
                      {isMe && <span className="text-xs font-extrabold text-[#1D4ED8]">(أنت)</span>}
                    </p>
                    {roundInfo && (
                      <p className="text-xs font-bold text-[#263A5C] mt-0.5">
                        الجولة:{' '}
                        <strong dir="ltr" className="inline-block font-mono-num text-[#1D4ED8]">
                          +{roundInfo.roundPoints}
                        </strong>
                        {' · '}فريدة: {roundInfo.uniqueCount} · مكررة: {roundInfo.duplicateCount}
                      </p>
                    )}
                  </div>
                </div>

                <div className="text-center shrink-0 rounded-xl bg-white border-2 border-[#0F1D36] px-3 py-1">
                  <p className="font-mono-num text-xl sm:text-2xl font-extrabold text-[#1D4ED8] leading-none">
                    {player.totalScore}
                  </p>
                  <p className="text-[10px] font-extrabold text-[#263A5C] mt-0.5">نقطة</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Completed Surprise Challenges Log */}
      {Array.isArray(room.challengeState?.history) && room.challengeState.history.length > 0 && (
        <section
          className="game-card rounded-3xl p-4 sm:p-6 mb-5"
          data-testid="challenge-history-section"
        >
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F1D36] mb-3 flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#FBBF24] border-2 border-[#0F1D36] flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 text-[#0F1D36]" aria-hidden="true" />
            </span>
            <span>سجل التحديات المفاجئة ({room.challengeState.history.length})</span>
          </h2>
          <ul className="space-y-2.5">
            {room.challengeState.history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-2xl border-2 border-[#0F1D36] bg-[#FEF3C7] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold text-[#163A9E]">
                    بعد الجولة {entry.afterRoundNumber} · {QUESTION_CATEGORY_LABEL_MAP[entry.category]}
                  </p>
                  <p className="font-display text-sm font-extrabold text-[#0F1D36] mt-0.5 leading-snug">
                    {entry.question}
                  </p>
                  <p className="text-xs font-bold text-[#263A5C] mt-0.5">
                    الإجابة الصحيحة: {entry.correctAnswer}
                  </p>
                </div>
                <div className="shrink-0 flex items-center justify-between sm:flex-col sm:items-end gap-1.5 pt-2 sm:pt-0 border-t-2 sm:border-t-0 border-dashed border-[#0F1D36]/20">
                  {entry.winnerPlayerId ? (
                    <>
                      <p className="text-xs font-extrabold text-[#166534]">
                        الفائز: {entry.winnerPlayerName}
                      </p>
                      <p dir="ltr" className="font-mono-num text-sm font-extrabold rounded-lg bg-[#DCFCE7] border border-[#15803D] text-[#166534] px-2 py-0.5">
                        +{entry.pointsAwarded}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-extrabold text-[#263A5C]">بدون فائز (0)</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Detailed Round Answers Breakdown */}
      {latestRound && (
        <section className="game-card rounded-3xl p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b-2 border-[#DBEAFE]">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
              تفاصيل الجولة {latestRound.roundNumber} (حرف {latestRound.letter})
            </h2>
            <span className="text-xs font-extrabold text-[#163A9E]">
              10 فريدة · 5 مكررة · 0 رفض/فارغ
            </span>
          </div>

          <div className="mt-4 space-y-5">
            {room.settings.categories.map((cat) => (
              <div key={cat.id}>
                <h3 className="font-display text-sm sm:text-base font-extrabold text-[#1D4ED8] mb-2">
                  {cat.label}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {standings.map((player) => {
                    const evalAns = latestRound.evaluatedAnswers[makeAnswerKey(player.id, cat.id)];
                    if (!evalAns) return null;

                    return (
                      <div
                        key={evalAns.answerKey}
                        className={`p-3 rounded-2xl border-2 flex items-center justify-between gap-2 ${
                          !evalAns.isApproved
                            ? evalAns.isEmpty
                              ? 'bg-[#F5F7FA] border-[#0F1D36]/20'
                              : 'bg-[#FEE2E2]/70 border-[#DC2626]'
                            : evalAns.isDuplicate
                              ? 'bg-[#FEF3C7] border-[#D97706]'
                              : 'bg-[#DCFCE7]/80 border-[#15803D]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#263A5C] truncate">{player.name}</p>
                          <p
                            className={`font-display text-sm sm:text-base font-extrabold truncate mt-0.5 ${
                              evalAns.isEmpty
                                ? 'text-[#263A5C]/45'
                                : !evalAns.isApproved
                                  ? 'text-[#991B1B] line-through'
                                  : 'text-[#0F1D36]'
                            }`}
                          >
                            {evalAns.isEmpty ? '—' : evalAns.rawText}
                          </p>
                        </div>

                        <div className="shrink-0 text-left flex flex-col items-end">
                          <span
                            dir="ltr"
                            className={`font-mono-num text-sm font-extrabold ${
                              evalAns.points === 10
                                ? 'text-[#166534]'
                                : evalAns.points === 5
                                  ? 'text-[#92400E]'
                                  : evalAns.isEmpty
                                    ? 'text-[#263A5C]/60'
                                    : 'text-[#991B1B]'
                            }`}
                          >
                            +{evalAns.points}
                          </span>
                          <span
                            className={`text-[11px] font-extrabold inline-flex items-center gap-0.5 ${
                              evalAns.points === 10
                                ? 'text-[#166534]'
                                : evalAns.points === 5
                                  ? 'text-[#92400E]'
                                  : evalAns.isEmpty
                                    ? 'text-[#263A5C]/60'
                                    : 'text-[#991B1B]'
                            }`}
                          >
                            {evalAns.points === 10 ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                فريدة
                              </>
                            ) : evalAns.points === 5 ? (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                مكررة
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3 h-3" aria-hidden="true" />
                                {evalAns.isEmpty ? 'فارغة' : 'مرفوضة'}
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

import React, { useMemo } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Copy,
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

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-8 animate-view-enter">
      {/* Host Inactivity Recovery Banner for Non-Hosts */}
      <HostClaimBanner
        room={room}
        currentPlayerId={currentPlayerId}
        serverOffsetMs={serverOffsetMs}
        onClaimHost={onClaimHost}
      />

      {/* Winner or Round Completion Banner */}
      <section
        className={`rounded-3xl p-4 sm:p-6 mb-5 border-2 border-[#0F1D36] ${
          isFinished ? 'bg-amber-400 text-[#0F1D36]' : 'ticket-surface'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-5">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <span
              className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shrink-0 border-2 border-[#0F1D36] ${
                isFinished ? 'bg-white text-amber-600' : 'bg-blue-50 text-[#1D4ED8]'
              }`}
            >
              <Trophy className="w-7 h-7 sm:w-8 sm:h-8" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold opacity-80">
                {isFinished
                  ? `انتهت المباراة (${room.completedRounds.length} جولات)`
                  : `نتائج الجولة ${latestRound?.roundNumber ?? 1} من ${room.settings.totalRounds} · حرف «${latestRound?.letter ?? ''}»`}
              </p>
              <h1 className="font-display text-xl sm:text-3xl font-black mt-0.5 leading-tight">
                {isFinished && winner
                  ? `الفائز: ${winner.name} (${winner.totalScore} نقطة)`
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
                className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-white border-2 border-[#0F1D36] text-[#0F1D36] hover:bg-blue-50 font-display font-extrabold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap btn-tactile"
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
                  className="flex-1 sm:flex-none min-h-[44px] px-4 sm:px-5 rounded-xl bg-[#0F1D36] hover:bg-slate-800 text-white font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap btn-tactile"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>إعادة اللعب</span>
                </button>
              )
            ) : isHost ? (
              <button
                type="button"
                onClick={onNextRound}
                className="flex-1 sm:flex-none min-h-[44px] px-4 sm:px-6 rounded-xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2 whitespace-nowrap btn-tactile"
              >
                <span>بدء الجولة التالية</span>
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <span className="flex-1 sm:flex-none text-xs sm:text-sm font-bold text-slate-600">
                بانتظار المضيف لبدء الجولة التالية...
              </span>
            )}

            <button
              type="button"
              onClick={onLeaveRoom}
              className="shrink-0 min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-white border border-[#0F1D36]/20 text-slate-700 hover:bg-slate-50 text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>مغادرة</span>
            </button>
          </div>
        </div>
      </section>

      {/* Cumulative Leaderboard */}
      <section className="ticket-surface rounded-3xl p-5 sm:p-6 mb-6">
        <h2 className="font-display text-lg font-extrabold text-[#0F1D36] mb-4">
          الترتيب العام للاعبين
        </h2>
        <ol className="divide-y divide-slate-100" data-testid="results-leaderboard">
          {standings.map((player, idx) => {
            const roundInfo = roundSummaryByPlayer.get(player.id);
            const isMe = player.id === currentPlayerId;
            return (
              <li
                key={player.id}
                className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl font-mono-num text-sm font-bold flex items-center justify-center shrink-0 border ${
                      idx === 0
                        ? 'bg-amber-400 border-[#0F1D36] text-[#0F1D36]'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <PlayerAvatar avatarId={player.avatarId} size={42} />
                  <div className="min-w-0">
                    <p className="font-bold text-sm sm:text-base text-[#0F1D36] truncate flex items-center gap-1.5 flex-wrap">
                      <span>{player.name}</span>
                      {idx === 0 && <Award className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />}
                      {isMe && <span className="text-xs font-bold text-[#1D4ED8]">(أنت)</span>}
                    </p>
                    {roundInfo && (
                      <p className="text-xs text-slate-500 mt-0.5">
                        نقاط الجولة:{' '}
                        <strong dir="ltr" className="inline-block font-mono-num text-emerald-700">
                          +{roundInfo.roundPoints}
                        </strong>
                        {' · '}فريدة: {roundInfo.uniqueCount} · مكررة: {roundInfo.duplicateCount}
                      </p>
                    )}
                  </div>
                </div>

                <div className="text-left shrink-0">
                  <p className="font-mono-num text-2xl font-bold text-[#1D4ED8]">
                    {player.totalScore}
                  </p>
                  <p className="text-[11px] font-bold text-slate-500">نقطة</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Completed Surprise Challenges Log (only shown after challenges occur; never reveals upcoming ones) */}
      {Array.isArray(room.challengeState?.history) && room.challengeState.history.length > 0 && (
        <section
          className="ticket-surface rounded-3xl p-5 sm:p-6 mb-6"
          data-testid="challenge-history-section"
        >
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F1D36] mb-3 flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
            <span>سجل التحديات المفاجئة ({room.challengeState.history.length})</span>
          </h2>
          <ul className="space-y-2.5">
            {room.challengeState.history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-2xl border border-amber-300/80 bg-amber-50/50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-slate-600">
                    بعد الجولة {entry.afterRoundNumber} · {QUESTION_CATEGORY_LABEL_MAP[entry.category]}
                  </p>
                  <p className="text-sm font-extrabold text-[#0F1D36] mt-0.5 leading-snug">
                    {entry.question}
                  </p>
                  <p className="text-xs font-bold text-slate-600 mt-0.5">
                    الإجابة الصحيحة: {entry.correctAnswer}
                  </p>
                </div>
                <div className="shrink-0 flex items-center justify-between sm:flex-col sm:items-end gap-2 pt-2 sm:pt-0 border-t border-amber-200/70 sm:border-t-0">
                  {entry.winnerPlayerId ? (
                    <>
                      <p className="text-xs font-extrabold text-emerald-700">
                        الفائز: {entry.winnerPlayerName}
                      </p>
                      <p dir="ltr" className="font-mono-num text-sm font-black text-emerald-700">
                        +{entry.pointsAwarded}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-bold text-slate-500">بدون فائز (0)</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Detailed Round Answers Breakdown */}
      {latestRound && (
        <section className="ticket-surface rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
              تفاصيل نقاط الجولة {latestRound.roundNumber} (حرف {latestRound.letter})
            </h2>
            <span className="text-xs font-bold text-slate-500">
              10 فريدة · 5 مكررة · 0 مرفوضة أو فارغة
            </span>
          </div>

          <div className="mt-4 space-y-5">
            {room.settings.categories.map((cat) => (
              <div key={cat.id}>
                <h3 className="font-display text-sm font-extrabold text-[#1D4ED8] mb-2">
                  {cat.label}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {standings.map((player) => {
                    const evalAns = latestRound.evaluatedAnswers[makeAnswerKey(player.id, cat.id)];
                    if (!evalAns) return null;

                    return (
                      <div
                        key={evalAns.answerKey}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                          !evalAns.isApproved
                            ? 'bg-slate-50 border-slate-200'
                            : evalAns.isDuplicate
                              ? 'bg-amber-50/60 border-amber-300'
                              : 'bg-emerald-50/60 border-emerald-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-500 truncate">{player.name}</p>
                          <p
                            className={`text-sm font-bold truncate mt-0.5 ${
                              evalAns.isEmpty ? 'text-slate-400' : 'text-[#0F1D36]'
                            }`}
                          >
                            {evalAns.isEmpty ? '—' : evalAns.rawText}
                          </p>
                        </div>

                        <div className="shrink-0 text-left flex flex-col items-end">
                          <span
                            dir="ltr"
                            className={`font-mono-num text-sm font-bold ${
                              evalAns.points === 10
                                ? 'text-emerald-700'
                                : evalAns.points === 5
                                  ? 'text-amber-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            +{evalAns.points}
                          </span>
                          <span className="text-[11px] font-bold text-slate-500 inline-flex items-center gap-0.5">
                            {evalAns.points === 10 ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                                فريدة
                              </>
                            ) : evalAns.points === 5 ? (
                              <>
                                <Copy className="w-3 h-3 text-amber-600" aria-hidden="true" />
                                مكررة
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3 h-3 text-red-500" aria-hidden="true" />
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

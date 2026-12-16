import React, { useMemo } from 'react';
import { ArrowRight, Award, Calendar, LogIn, RefreshCw, Trophy } from 'lucide-react';
import type { MatchHistoryRecord } from '../engine/types.ts';
import type { CloudUserProfile } from '../services/cloudSync.ts';
import { PlayerAvatar } from './Avatars.tsx';

interface HistoryScreenProps {
  history: MatchHistoryRecord[];
  loading: boolean;
  isSignedIn: boolean;
  cloudProfile: CloudUserProfile | null;
  onSignIn: () => void;
  onRefresh: () => void;
  onBackHome: () => void;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  history,
  loading,
  isSignedIn,
  cloudProfile,
  onSignIn,
  onRefresh,
  onBackHome,
}) => {
  const stats = useMemo(() => {
    const totalMatches = history.length;
    const totalRounds = history.reduce((sum, m) => sum + m.totalRounds, 0);
    let highestScore = 0;
    let topPlayer = '—';
    const letterFreq = new Map<string, number>();

    for (const match of history) {
      for (const l of match.letters) {
        letterFreq.set(l, (letterFreq.get(l) ?? 0) + 1);
      }
      if (match.winnerScore > highestScore) {
        highestScore = match.winnerScore;
        topPlayer = match.winnerName;
      }
    }

    let mostPlayedLetter = '—';
    let maxLetterCount = 0;
    for (const [letter, count] of letterFreq.entries()) {
      if (count > maxLetterCount) {
        maxLetterCount = count;
        mostPlayedLetter = letter;
      }
    }

    return { totalMatches, totalRounds, highestScore, topPlayer, mostPlayedLetter };
  }, [history]);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-10 animate-view-enter">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0F1D36]">
            سجل النتائج والإحصائيات
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            أرشيف المباريات المكتملة وأعلى النقاط المسجلة عبر الغرف.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-white border border-[#0F1D36]/20 text-sm font-bold text-[#0F1D36] hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#1D4ED8] text-white text-sm font-bold whitespace-nowrap btn-tactile"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>العودة للرئيسية</span>
          </button>
        </div>
      </div>

      {/* Cloud Profile Sync Strip */}
      {isSignedIn && cloudProfile ? (
        <div className="ticket-surface rounded-2xl p-4 sm:p-5 mb-6 flex flex-wrap items-center justify-between gap-4 border-r-4 border-r-[#1D4ED8]">
          <div className="flex items-center gap-3 min-w-0">
            <PlayerAvatar avatarId={cloudProfile.avatarId} size={44} />
            <div className="min-w-0">
              <p className="font-display text-base font-extrabold text-[#0F1D36] truncate">
                {cloudProfile.displayName}
              </p>
              <p className="text-xs text-slate-600">
                سجلّك السحابي محفوظ تلقائيًا عبر جميع أجهزتك.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-5 text-xs sm:text-sm font-bold text-[#0F1D36]">
            <div>
              <span className="text-slate-500 font-normal">انتصاراتك: </span>
              <span className="font-mono-num text-[#059669]">{cloudProfile.matchesWon}</span>
            </div>
            <div>
              <span className="text-slate-500 font-normal">مجموع نقاطك: </span>
              <span className="font-mono-num text-[#1D4ED8]">{cloudProfile.totalPoints}</span>
            </div>
            <div>
              <span className="text-slate-500 font-normal">أعلى نتيجة: </span>
              <span className="font-mono-num text-[#D97706]">{cloudProfile.bestScore}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="ticket-surface rounded-2xl p-4 sm:p-5 mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold text-sm text-[#0F1D36]">
              احفظ سجل مبارياتك وإحصائياتك في السحابة
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              سجّل دخولك بحساب Google لمزامنة اسمك وصورتك ونتائجك عبر جميع أجهزتك.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0F1D36] text-white text-sm font-bold hover:bg-[#1E293B] whitespace-nowrap transition-colors"
          >
            <LogIn className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
            <span>تسجيل الدخول بحساب Google</span>
          </button>
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-8">
        <div className="ticket-surface rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-bold text-slate-500">إجمالي المباريات</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-[#0F1D36]">
            {stats.totalMatches}
          </p>
        </div>
        <div className="ticket-surface rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-bold text-slate-500">الجولات الملعوبة</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-[#1D4ED8]">
            {stats.totalRounds}
          </p>
        </div>
        <div className="ticket-surface rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-bold text-slate-500">أعلى مجموع نقاط</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-[#D97706]">
            {stats.highestScore}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 truncate">{stats.topPlayer}</p>
        </div>
        <div className="ticket-surface rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-bold text-slate-500">أكثر حرف ظهر</p>
          <p className="mt-2 font-display text-2xl sm:text-3xl font-black text-[#059669]">
            {stats.mostPlayedLetter}
          </p>
        </div>
      </div>

      {/* Match History List */}
      {loading && history.length === 0 ? (
        <div className="ticket-surface rounded-3xl p-10 text-center text-slate-500 font-bold">
          جارٍ تحميل السجل...
        </div>
      ) : history.length === 0 ? (
        <div className="ticket-surface rounded-3xl p-10 text-center">
          <Trophy className="w-10 h-10 text-amber-500 mx-auto mb-3" aria-hidden="true" />
          <h2 className="font-display text-xl font-extrabold text-[#0F1D36]">
            لا توجد مباريات مكتملة بعد
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
            بمجرد إنهاء أول مباراة مع أصدقائك، سيظهر هنا سجل كامل بالترتيب، الحروف المستخدمة، والإجابات الفريدة.
          </p>
          <button
            type="button"
            onClick={onBackHome}
            className="mt-5 min-h-[44px] px-6 rounded-xl bg-[#1D4ED8] text-white text-sm font-bold btn-tactile"
          >
            ابدأ أول غرفة الآن
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {history.map((match) => (
            <article key={match.id} className="ticket-surface rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600">
                  <span className="font-mono-num font-bold text-[#0F1D36]">غرفة {match.roomCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{match.totalRounds} جولات</span>
                  <span aria-hidden="true">·</span>
                  <span>الحروف: {match.letters.join('، ')}</span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <time dateTime={new Date(match.finishedAt).toISOString()}>
                    {new Intl.DateTimeFormat('ar-EG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(match.finishedAt))}
                  </time>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {match.players.map((p) => (
                  <div
                    key={p.playerId}
                    className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${
                      p.rank === 1
                        ? 'bg-amber-50/70 border-amber-300'
                        : 'bg-slate-50/70 border-slate-200/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-num text-sm font-bold text-slate-500 w-5 text-center shrink-0">
                        #{p.rank}
                      </span>
                      <PlayerAvatar avatarId={p.avatarId} size={36} />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#0F1D36] truncate flex items-center gap-1">
                          <span>{p.name}</span>
                          {p.rank === 1 && <Award className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />}
                        </p>
                        <p className="text-xs text-slate-500">
                          فريدة: {p.uniqueAnswers} · مكررة: {p.duplicateAnswers}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-num text-lg font-bold text-[#1D4ED8] shrink-0">
                      {p.totalScore}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

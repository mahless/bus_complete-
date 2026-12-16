import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Gavel,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from 'lucide-react';
import { findMatchingAnswerGroups } from '../engine/scoring.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { getVotingProgress, makeAnswerKey } from '../engine/voting.ts';
import { soundFx } from '../services/soundFx.ts';
import { PlayerAvatar } from './Avatars.tsx';

interface ReviewScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  onCastVote: (answerKey: string, approve: boolean) => void;
  onFinalizeVoting: () => void;
}

export const ReviewScreen: React.FC<ReviewScreenProps> = ({
  room,
  currentPlayerId,
  onCastVote,
  onFinalizeVoting,
}) => {
  const round = room.currentRound;
  const isHost = room.hostId === currentPlayerId;
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');

  const playerById = useMemo(
    () => new Map(room.players.map((p) => [p.id, p])),
    [room.players],
  );

  if (!round) return null;

  const endedByPlayer = round.endedByPlayerId ? playerById.get(round.endedByPlayerId) : null;
  const onlineIds = room.players.filter((p) => p.isOnline).map((p) => p.id);
  const progress = getVotingProgress(round, onlineIds.length >= 2 ? onlineIds : round.roundPlayerIds);

  const visibleCategories =
    selectedCategoryId === 'all'
      ? room.settings.categories
      : room.settings.categories.filter((c) => c.id === selectedCategoryId);

  const handleVote = (answerKey: string, approve: boolean) => {
    soundFx.playVoteClick(approve);
    onCastVote(answerKey, approve);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-5 sm:py-8 animate-view-enter">
      {/* Review Summary Banner */}
      <section className="ticket-surface rounded-3xl p-5 sm:p-6 mb-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-amber-400 border-2 border-[#0F1D36] flex items-center justify-center shrink-0">
              <span className="font-display text-4xl font-black text-[#0F1D36]">{round.letter}</span>
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-black text-[#0F1D36]">
                مراجعة الإجابات والتصويت — الجولة {round.roundNumber}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {round.endReason === 'autobus_complete' && endedByPlayer
                  ? `أوقف «${endedByPlayer.name}» الجولة بضغط أوتوبيس كومبليت`
                  : 'انتهى مؤقت 200 ثانية وتم إغلاق جميع الإجابات تلقائيًا'}
                {' · '}
                الأصوات المسجلة:{' '}
                <strong className="font-mono-num text-[#1D4ED8]">
                  {progress.castVotes} / {progress.requiredVotes}
                </strong>
              </p>
            </div>
          </div>

          {isHost && (
            <button
              type="button"
              onClick={onFinalizeVoting}
              className="min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 whitespace-nowrap btn-tactile"
            >
              <Gavel className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>اعتماد التصويت واحتساب النقاط</span>
            </button>
          )}
        </div>

        <p className="mt-4 pt-3.5 ticket-divider text-xs sm:text-sm text-slate-600 leading-relaxed">
          صوّت على إجابات اللاعبين الآخرين فقط (لا يمكنك التصويت على إجابتك). تُقبل الإجابة بأغلبية
          الأصوات، وفي حال التعادل تُحتسب لصالح اللاعب.
        </p>
      </section>

      {/* Interactive Category Filter Bar */}
      <div
        role="tablist"
        aria-label="تصفية التصنيفات للمراجعة"
        className="flex items-center gap-2 overflow-x-auto pb-2 mb-5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedCategoryId === 'all'}
          onClick={() => setSelectedCategoryId('all')}
          className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors ${
            selectedCategoryId === 'all'
              ? 'bg-[#0F1D36] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          جميع التصنيفات ({room.settings.categories.length})
        </button>
        {room.settings.categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={selectedCategoryId === cat.id}
            onClick={() => setSelectedCategoryId(cat.id)}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors ${
              selectedCategoryId === cat.id
                ? 'bg-[#1D4ED8] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Category Answer Cards */}
      <div className="space-y-6">
        {visibleCategories.map((cat) => {
          const matchingGroups = findMatchingAnswerGroups(round, cat.id);

          return (
            <section key={cat.id} className="ticket-surface rounded-3xl p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
                <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
                  تصنيف: {cat.label}
                </h2>
                <span className="text-xs font-bold text-slate-500">
                  الحرف المطلوب: {round.letter}
                </span>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {round.roundPlayerIds.map((pid) => {
                  const answerKey = makeAnswerKey(pid, cat.id);
                  const entry = round.answers[answerKey];
                  const owner = playerById.get(pid);
                  if (!entry) return null;

                  const isOwnAnswer = pid === currentPlayerId;
                  const voteMap = round.votes[answerKey] ?? {};
                  const myVote = Object.prototype.hasOwnProperty.call(voteMap, currentPlayerId)
                    ? voteMap[currentPlayerId]
                    : null;

                  const eligibleCount = Math.max(0, round.roundPlayerIds.length - 1);
                  const yesCount = Object.values(voteMap).filter(Boolean).length;
                  const noCount = Object.values(voteMap).filter((v) => !v).length;

                  const dupGroup = entry.normalizedText
                    ? matchingGroups.get(entry.normalizedText)
                    : undefined;
                  const isMatchedDuplicate = Boolean(dupGroup && dupGroup.length >= 2);

                  return (
                    <div
                      key={answerKey}
                      className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <PlayerAvatar
                          avatarId={owner?.avatarId ?? 'bus_captain'}
                          size={42}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-bold text-[#0F1D36]">
                              {owner?.name ?? 'لاعب'}
                            </span>
                            {isOwnAnswer && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-bold text-[#1D4ED8]">إجابتك</span>
                              </>
                            )}
                            {isMatchedDuplicate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                  متطابقة ({dupGroup!.length} لاعبين · 5 نقاط)
                                </span>
                              </>
                            )}
                            {!entry.isEmpty && !entry.startsWithLetter && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-bold text-red-700">
                                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                  لا تبدأ بحرف {round.letter}
                                </span>
                              </>
                            )}
                          </div>

                          <p
                            className={`mt-1 font-display text-lg font-extrabold break-words ${
                              entry.isEmpty ? 'text-slate-400 font-medium text-base' : 'text-[#0F1D36]'
                            }`}
                          >
                            {entry.isEmpty ? 'لم يكتب إجابة (0 نقطة)' : entry.rawText}
                          </p>

                          {!entry.isEmpty && eligibleCount > 0 && (
                            <p className="mt-0.5 text-xs text-slate-500 font-mono-num">
                              قبول: {yesCount} · رفض: {noCount} (المؤهلون: {eligibleCount})
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Voting Controls */}
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.isEmpty ? (
                          <span className="text-xs font-bold text-slate-400">
                            فارغة · 0 نقطة
                          </span>
                        ) : isOwnAnswer ? (
                          <span className="text-xs font-bold text-slate-500">
                            بانتظار تصويت الآخرين
                          </span>
                        ) : myVote !== null ? (
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                              myVote ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {myVote ? (
                              <>
                                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                <span>صوّتَّ بالقبول</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-4 h-4" aria-hidden="true" />
                                <span>صوّتَّ بالرفض</span>
                              </>
                            )}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleVote(answerKey, true)}
                              aria-label={`قبول إجابة ${owner?.name ?? ''} في ${cat.label}: ${entry.rawText}`}
                              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap btn-tactile"
                            >
                              <ThumbsUp className="w-4 h-4" aria-hidden="true" />
                              <span>صحيحة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVote(answerKey, false)}
                              aria-label={`رفض إجابة ${owner?.name ?? ''} في ${cat.label}: ${entry.rawText}`}
                              className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-red-50 text-red-700 border-2 border-red-300 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                            >
                              <ThumbsDown className="w-4 h-4" aria-hidden="true" />
                              <span>مرفوضة</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Bottom Host Finalize Action if many categories */}
      {isHost && (
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onFinalizeVoting}
            className="w-full sm:w-auto min-h-[48px] px-6 rounded-2xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2 btn-tactile"
          >
            <Check className="w-5 h-5" aria-hidden="true" />
            <span>إنهاء المراجعة وعرض النقاط</span>
          </button>
        </div>
      )}
    </div>
  );
};

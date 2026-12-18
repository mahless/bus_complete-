import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Gavel,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from 'lucide-react';
import { normalizeArabicAnswer, sanitizeAnswerText } from '../engine/arabic.ts';
import { findMatchingAnswerGroups } from '../engine/scoring.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { getVotingProgress, makeAnswerKey } from '../engine/voting.ts';
import { loadRoundDrafts } from '../services/sessionStorage.ts';
import { soundFx } from '../services/soundFx.ts';
import { PlayerAvatar } from './Avatars.tsx';
import { HostClaimBanner } from './HostClaimBanner.tsx';

interface ReviewScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  isSyncingOwnAnswers?: boolean;
  onRetrySyncAnswers?: () => Promise<boolean>;
  onCastVote: (answerKey: string, approve: boolean) => void;
  onCastBulkVotes: (votes: Record<string, boolean>) => void;
  onClaimHost: () => void;
  onFinalizeVoting: () => void;
}

export const ReviewScreen: React.FC<ReviewScreenProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  isSyncingOwnAnswers = false,
  onRetrySyncAnswers,
  onCastVote,
  onCastBulkVotes,
  onClaimHost,
  onFinalizeVoting,
}) => {
  const round = room.currentRound;
  const isHost = room.hostId === currentPlayerId;
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [retryingManual, setRetryingManual] = useState(false);
  const [settlingAnswers, setSettlingAnswers] = useState(false);

  // Brief 2.5s settling notice right after lock so Host sees late-arriving answers on slow mobile networks
  useEffect(() => {
    if (!round?.lockedAt) {
      setSettlingAnswers(false);
      return;
    }
    const remaining = Math.max(0, round.lockedAt + 2500 - Date.now());
    if (remaining <= 0) {
      setSettlingAnswers(false);
      return;
    }
    setSettlingAnswers(true);
    const timer = setTimeout(() => setSettlingAnswers(false), remaining);
    return () => clearTimeout(timer);
  }, [round?.roundNumber, round?.lockedAt]);

  const playerById = useMemo(
    () => new Map(room.players.map((p) => [p.id, p])),
    [room.players],
  );

  const missingOwnLocalAnswers = useMemo(() => {
    if (!round) return false;
    const localDrafts = loadRoundDrafts(room.code, round.roundNumber);
    for (const cat of room.settings.categories) {
      const localNorm = normalizeArabicAnswer(sanitizeAnswerText(localDrafts[cat.id] ?? ''));
      if (!localNorm) continue;
      const remoteEntry = round.answers[makeAnswerKey(currentPlayerId, cat.id)];
      if (!remoteEntry || remoteEntry.isEmpty || remoteEntry.normalizedText !== localNorm) {
        return true;
      }
    }
    return false;
  }, [room.code, room.settings.categories, round, currentPlayerId]);

  if (!round) return null;

  const endedByPlayer = round.endedByPlayerId ? playerById.get(round.endedByPlayerId) : null;
  const hostPlayer = playerById.get(room.hostId);
  const progress = getVotingProgress(round, room.hostId);

  const visibleCategories =
    selectedCategoryId === 'all'
      ? room.settings.categories
      : room.settings.categories.filter((c) => c.id === selectedCategoryId);

  const handleVote = (answerKey: string, approve: boolean) => {
    if (!isHost) return;
    soundFx.playVoteClick(approve);
    onCastVote(answerKey, approve);
  };

  // Compute unapproved valid-letter answers for 1-click host fast approval (single atomic write!)
  const pendingValidVotesMap: Record<string, boolean> = {};
  if (isHost) {
    for (const [key, entry] of Object.entries(round.answers)) {
      if (entry.isEmpty || !entry.startsWithLetter) continue;
      const hostVoted = round.votes[key]?.[room.hostId];
      if (hostVoted !== true) {
        pendingValidVotesMap[key] = true;
      }
    }
  }
  const pendingValidCount = Object.keys(pendingValidVotesMap).length;

  const handleBulkApproveAllValid = () => {
    if (!isHost || pendingValidCount === 0) return;
    soundFx.playVoteClick(true);
    onCastBulkVotes(pendingValidVotesMap);
  };

  const handleBulkApproveCategory = (categoryId: string) => {
    if (!isHost) return;
    const catVotes: Record<string, boolean> = {};
    for (const pid of round.roundPlayerIds) {
      const key = makeAnswerKey(pid, categoryId);
      const entry = round.answers[key];
      if (!entry || entry.isEmpty || !entry.startsWithLetter) continue;
      if (round.votes[key]?.[room.hostId] !== true) {
        catVotes[key] = true;
      }
    }
    if (Object.keys(catVotes).length === 0) return;
    soundFx.playVoteClick(true);
    onCastBulkVotes(catVotes);
  };

  const handleManualRetry = async () => {
    if (!onRetrySyncAnswers || retryingManual) return;
    setRetryingManual(true);
    try {
      await onRetrySyncAnswers();
    } finally {
      setRetryingManual(false);
    }
  };

  const syncingNow = isSyncingOwnAnswers || retryingManual;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-5 sm:py-8 animate-view-enter">
      {/* Answer Sync Status / Unstable Network Recovery Banner */}
      {(syncingNow || missingOwnLocalAnswers) && (
        <div
          role="status"
          aria-live="polite"
          className="mb-4 rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-[#0F1D36]">
            <RefreshCw
              className={`w-4 h-4 text-amber-700 shrink-0 ${syncingNow ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {syncingNow
                ? 'جارٍ مزامنة إجاباتك مع المضيف...'
                : 'بعض إجاباتك لم تصل بعد بسبب ضعف الشبكة — اضغط لإعادة إرسالها الآن.'}
            </span>
          </div>
          {!syncingNow && onRetrySyncAnswers && (
            <button
              type="button"
              onClick={() => void handleManualRetry()}
              className="min-h-[38px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#0F1D36] text-xs font-extrabold whitespace-nowrap btn-tactile"
            >
              إعادة إرسال إجاباتي
            </button>
          )}
        </div>
      )}

      {/* Host Inactivity Recovery Banner for Non-Hosts */}
      <HostClaimBanner
        room={room}
        currentPlayerId={currentPlayerId}
        serverOffsetMs={serverOffsetMs}
        onClaimHost={onClaimHost}
      />

      {/* Review Summary Banner */}
      <section className="ticket-surface rounded-3xl p-5 sm:p-6 mb-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-amber-400 border-2 border-[#0F1D36] flex items-center justify-center shrink-0">
              <span className="font-display text-4xl font-black text-[#0F1D36]">{round.letter}</span>
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-black text-[#0F1D36]">
                مراجعة واعتماد الإجابات — الجولة {round.roundNumber}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {round.endReason === 'autobus_complete' && endedByPlayer
                  ? `أوقف «${endedByPlayer.name}» الجولة بضغط أوتوبيس كومبليت`
                  : `انتهى مؤقت ${round.durationSec || 150} ثانية وتم إغلاق جميع الإجابات تلقائيًا`}
                {' · '}
                الإجابات المراجعة:{' '}
                <strong className="font-mono-num text-[#1D4ED8]">
                  {progress.castVotes} / {progress.requiredVotes}
                </strong>
              </p>
            </div>
          </div>

          {isHost && (
            <div className="flex flex-wrap items-center gap-2">
              {pendingValidCount > 0 && (
                <button
                  type="button"
                  data-testid="bulk-approve-valid-btn"
                  onClick={handleBulkApproveAllValid}
                  className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 whitespace-nowrap btn-tactile"
                >
                  <CheckCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>اعتماد كل الصحيحة ({pendingValidCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onFinalizeVoting}
                className="min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 whitespace-nowrap btn-tactile"
              >
                <Gavel className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>اعتماد النتائج واحتساب النقاط</span>
              </button>
            </div>
          )}
        </div>

        <div className="mt-4 pt-3.5 ticket-divider flex items-start gap-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <Crown className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          {isHost ? (
            <div className="space-y-1">
              <p>
                أنت مضيف الغرفة: اعتمد الإجابات الصحيحة أو ارفض غير الصحيحة لكل اللاعبين (يمكنك
                تعديل اختيارك في أي وقت)، ثم اضغط «اعتماد النتائج واحتساب النقاط».
              </p>
              {settlingAnswers && (
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D4ED8]">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>جارٍ استلام آخر إجابات اللاعبين عبر الشبكة...</span>
                </p>
              )}
            </div>
          ) : (
            <p>
              المضيف <strong className="text-[#0F1D36]">«{hostPlayer?.name ?? 'المضيف'}»</strong>{' '}
              هو المسؤول فقط عن مراجعة واعتماد الإجابات الصحيحة الآن — يمكنك متابعة القرارات مباشرة
              أدناه.
            </p>
          )}
        </div>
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

          const catPendingValidCount = isHost
            ? round.roundPlayerIds.filter((pid) => {
                const key = makeAnswerKey(pid, cat.id);
                const e = round.answers[key];
                return e && !e.isEmpty && e.startsWithLetter && round.votes[key]?.[room.hostId] !== true;
              }).length
            : 0;

          return (
            <section key={cat.id} className="ticket-surface rounded-3xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
                <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
                  تصنيف: {cat.label}
                </h2>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">
                    الحرف المطلوب: {round.letter}
                  </span>
                  {isHost && catPendingValidCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleBulkApproveCategory(cat.id)}
                      className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                    >
                      <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>اعتماد الكل ({catPendingValidCount})</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {round.roundPlayerIds.map((pid) => {
                  const answerKey = makeAnswerKey(pid, cat.id);
                  const entry = round.answers[answerKey];
                  const owner = playerById.get(pid);
                  if (!entry) return null;

                  const isOwnAnswer = pid === currentPlayerId;
                  const voteMap = round.votes[answerKey] ?? {};
                  const hostDecision: boolean | null = Object.prototype.hasOwnProperty.call(
                    voteMap,
                    room.hostId,
                  )
                    ? Boolean(voteMap[room.hostId])
                    : null;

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
                        </div>
                      </div>

                      {/* Host-Only Approval Controls / Guest Live Status */}
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.isEmpty ? (
                          <span className="text-xs font-bold text-slate-400">
                            فارغة · 0 نقطة
                          </span>
                        ) : isHost ? (
                          <>
                            <button
                              type="button"
                              aria-pressed={hostDecision === true}
                              onClick={() => handleVote(answerKey, true)}
                              aria-label={`اعتماد إجابة ${owner?.name ?? ''} في ${cat.label}: ${entry.rawText}`}
                              className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                                hostDecision === true
                                  ? 'bg-emerald-600 text-white border-2 border-emerald-700 shadow-sm'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-2 border-emerald-300'
                              }`}
                            >
                              <ThumbsUp className="w-4 h-4" aria-hidden="true" />
                              <span>{hostDecision === true ? 'معتمدة ✓' : 'صحيحة'}</span>
                            </button>
                            <button
                              type="button"
                              aria-pressed={hostDecision === false}
                              onClick={() => handleVote(answerKey, false)}
                              aria-label={`رفض إجابة ${owner?.name ?? ''} في ${cat.label}: ${entry.rawText}`}
                              className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                                hostDecision === false
                                  ? 'bg-red-600 text-white border-2 border-red-700 shadow-sm'
                                  : 'bg-white hover:bg-red-50 text-red-700 border-2 border-red-300'
                              }`}
                            >
                              <ThumbsDown className="w-4 h-4" aria-hidden="true" />
                              <span>{hostDecision === false ? 'مرفوضة ✕' : 'مرفوضة'}</span>
                            </button>
                          </>
                        ) : hostDecision === true ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs sm:text-sm font-bold">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            <span>اعتمدها المضيف</span>
                          </span>
                        ) : hostDecision === false ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-bold">
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            <span>رفضها المضيف</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500">
                            <Clock className="w-4 h-4" aria-hidden="true" />
                            <span>بانتظار اعتماد المضيف</span>
                          </span>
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

      {/* Bottom Host Finalize Action */}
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

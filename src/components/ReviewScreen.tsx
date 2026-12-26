import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Loader2,
  RefreshCw,
  X,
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
  onSetDuplicate?: (answerKey: string, isDuplicate: boolean) => void;
  onClaimHost: () => void;
  onFinalizeVoting: () => Promise<boolean> | void;
}

export const ReviewScreen: React.FC<ReviewScreenProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  isSyncingOwnAnswers = false,
  onRetrySyncAnswers,
  onCastVote,
  onSetDuplicate,
  onClaimHost,
  onFinalizeVoting,
}) => {
  const round = room.currentRound;
  const isHost = room.hostId === currentPlayerId;
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [retryingManual, setRetryingManual] = useState(false);
  const [settlingAnswers, setSettlingAnswers] = useState(false);
  const [optimisticVotes, setOptimisticVotes] = useState<Record<string, boolean>>({});
  const [optimisticDuplicates, setOptimisticDuplicates] = useState<Record<string, boolean>>({});
  const [finalizing, setFinalizing] = useState(false);

  // Reset local optimistic decisions when round changes or host role changes
  useEffect(() => {
    setOptimisticVotes({});
    setOptimisticDuplicates({});
    setFinalizing(false);
  }, [round?.roundNumber, isHost]);

  // Clear optimistic entries once server/Firestore state confirms them
  useEffect(() => {
    if (!round || !isHost) return;
    setOptimisticVotes((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const k of keys) {
        const voteMap = round.votes[k];
        if (voteMap && Object.prototype.hasOwnProperty.call(voteMap, room.hostId) && Boolean(voteMap[room.hostId]) === prev[k]) {
          delete next[k];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setOptimisticDuplicates((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const k of keys) {
        const remoteVal = Boolean(round.manualDuplicates?.[k]);
        if (remoteVal === prev[k]) {
          delete next[k];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [round, isHost, room.hostId]);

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

  const getEffectiveHostDecision = (answerKey: string): boolean | null => {
    if (isHost && Object.prototype.hasOwnProperty.call(optimisticVotes, answerKey)) {
      return optimisticVotes[answerKey];
    }
    const voteMap = round.votes[answerKey];
    if (voteMap && Object.prototype.hasOwnProperty.call(voteMap, room.hostId)) {
      return Boolean(voteMap[room.hostId]);
    }
    return null;
  };

  const getEffectiveManualDuplicate = (answerKey: string): boolean => {
    if (isHost && Object.prototype.hasOwnProperty.call(optimisticDuplicates, answerKey)) {
      return optimisticDuplicates[answerKey];
    }
    return Boolean(round.manualDuplicates?.[answerKey]);
  };

  const endedByPlayer = round.endedByPlayerId ? playerById.get(round.endedByPlayerId) : null;
  const hostPlayer = playerById.get(room.hostId);
  const baseProgress = getVotingProgress(round, room.hostId);

  // Track rejected & manually/auto-duplicated non-empty answers (matches scoring engine)
  const matchingGroupsByCategory = new Map(
    room.settings.categories.map((cat) => [cat.id, findMatchingAnswerGroups(round, cat.id)]),
  );

  let rejectedCount = 0;
  let duplicateCount = 0;
  for (const [k, entry] of Object.entries(round.answers)) {
    if (entry.isEmpty) continue;
    const d = isHost
      ? getEffectiveHostDecision(k)
      : round.votes[k] && Object.prototype.hasOwnProperty.call(round.votes[k], room.hostId)
        ? Boolean(round.votes[k][room.hostId])
        : null;
    const rejected = d === false || (d === null && !entry.startsWithLetter);
    if (rejected) {
      rejectedCount += 1;
      continue;
    }
    const dupGroup = entry.normalizedText
      ? matchingGroupsByCategory.get(entry.categoryId)?.get(entry.normalizedText)
      : undefined;
    const autoDup = Boolean(dupGroup && dupGroup.length >= 2);
    if (autoDup || getEffectiveManualDuplicate(k)) {
      duplicateCount += 1;
    }
  }
  const acceptedCount = Math.max(0, baseProgress.requiredVotes - rejectedCount);

  const visibleCategories =
    selectedCategoryId === 'all'
      ? room.settings.categories
      : room.settings.categories.filter((c) => c.id === selectedCategoryId);

  const handleVote = (answerKey: string, approve: boolean) => {
    if (!isHost || finalizing) return;
    soundFx.playVoteClick(approve);
    setOptimisticVotes((prev) => ({ ...prev, [answerKey]: approve }));
    if (!approve) {
      setOptimisticDuplicates((prev) => ({ ...prev, [answerKey]: false }));
    }
    onCastVote(answerKey, approve);
  };

  const handleToggleDuplicate = (answerKey: string, nextDuplicate: boolean) => {
    if (!isHost || finalizing) return;
    soundFx.playVoteClick(true);
    setOptimisticDuplicates((prev) => ({ ...prev, [answerKey]: nextDuplicate }));
    if (nextDuplicate) {
      // Ensure the answer is approved (5 pts duplicate) rather than rejected (0 pts)
      setOptimisticVotes((prev) => ({ ...prev, [answerKey]: true }));
    }
    onSetDuplicate?.(answerKey, nextDuplicate);
  };

  const handleFinalizeClick = async () => {
    if (!isHost || finalizing) return;
    setFinalizing(true);
    try {
      const ok = await onFinalizeVoting();
      if (ok === false) {
        setFinalizing(false);
      }
    } catch {
      setFinalizing(false);
    }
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
    <div className="mx-auto w-full max-w-5xl px-3.5 sm:px-6 py-4 sm:py-8 animate-view-enter">
      {/* Answer Sync Status / Unstable Network Recovery Banner */}
      {(syncingNow || missingOwnLocalAnswers) && (
        <div
          role="status"
          aria-live="polite"
          className="mb-4 rounded-2xl border-[2.5px] border-[#0F1D36] bg-[#FEF3C7] shadow-[0_3px_0_#0F1D36] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-extrabold text-[#0F1D36]">
            <RefreshCw
              className={`w-4 h-4 text-[#D97706] shrink-0 ${syncingNow ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {syncingNow
                ? 'جارٍ مزامنة إجاباتك مع المضيف...'
                : 'بعض إجاباتك لم تصل بعد — اضغط لإعادة إرسالها الآن.'}
            </span>
          </div>
          {!syncingNow && onRetrySyncAnswers && (
            <button
              type="button"
              onClick={() => void handleManualRetry()}
              className="min-h-[40px] px-4 rounded-xl game-btn game-btn-amber text-xs font-extrabold whitespace-nowrap"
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
      <section className="game-card rounded-3xl p-4 sm:p-6 mb-5">
        <div className="flex items-center gap-3.5 sm:gap-4">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl game-cube-amber flex items-center justify-center shrink-0">
            <span className="font-display text-4xl sm:text-5xl font-extrabold leading-none">
              {round.letter}
            </span>
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-2xl font-extrabold text-[#0F1D36] leading-tight">
              مراجعة الجولة {round.roundNumber}
            </h1>
            <p className="text-xs sm:text-sm font-bold text-[#263A5C] mt-1">
              {round.endReason === 'autobus_complete' && endedByPlayer
                ? `أوقف «${endedByPlayer.name}» الأتوبيس!`
                : `انتهى وقت الجولة (${round.durationSec || 120} ثانية)`}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
              <span className="inline-flex items-center gap-1 rounded-xl bg-[#DCFCE7] border-2 border-[#15803D] text-[#166534] px-2 py-0.5">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>فريدة/مقبولة:</span>
                <span className="font-mono-num">{acceptedCount}</span>
              </span>
              {duplicateCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] px-2 py-0.5">
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>مكررة:</span>
                  <span className="font-mono-num">{duplicateCount}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] px-2 py-0.5">
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>مرفوضة:</span>
                <span className="font-mono-num">{rejectedCount}</span>
              </span>
            </div>
          </div>
        </div>

        {(!isHost || settlingAnswers) && (
          <div className="mt-4 pt-3 ticket-divider flex items-start gap-2 text-xs sm:text-sm font-bold text-[#263A5C] leading-relaxed">
            {isHost ? (
              <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1D4ED8]">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>جارٍ استلام آخر إجابات اللاعبين...</span>
              </p>
            ) : (
              <>
                <Crown className="w-4 h-4 text-[#D97706] fill-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  المضيف <strong className="text-[#0F1D36]">«{hostPlayer?.name ?? 'المضيف'}»</strong>{' '}
                  يراجع الإجابات الآن — تابع القرارات مباشرة بالأسفل.
                </p>
              </>
            )}
          </div>
        )}
      </section>

      {/* Interactive Category Filter Tabs */}
      <div
        role="tablist"
        aria-label="تصفية التصنيفات للمراجعة"
        className="flex items-center gap-2 overflow-x-auto pb-2 mb-4"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedCategoryId === 'all'}
          onClick={() => setSelectedCategoryId('all')}
          className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-display font-extrabold whitespace-nowrap shrink-0 border-2 transition-colors ${
            selectedCategoryId === 'all'
              ? 'bg-[#0F1D36] text-white border-[#0F1D36] shadow-[0_2px_0_#0F1D36]'
              : 'bg-white border-[#0F1D36]/25 text-[#0F1D36] hover:border-[#1D4ED8]'
          }`}
        >
          الكل ({room.settings.categories.length})
        </button>
        {room.settings.categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={selectedCategoryId === cat.id}
            onClick={() => setSelectedCategoryId(cat.id)}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-display font-extrabold whitespace-nowrap shrink-0 border-2 transition-colors ${
              selectedCategoryId === cat.id
                ? 'bg-[#1D4ED8] text-white border-[#0F1D36] shadow-[0_2px_0_#0F1D36]'
                : 'bg-white border-[#0F1D36]/25 text-[#0F1D36] hover:border-[#1D4ED8]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Category Answer Cards */}
      <div className="space-y-4 sm:space-y-5">
        {visibleCategories.map((cat) => {
          const matchingGroups = matchingGroupsByCategory.get(cat.id) ?? new Map<string, string[]>();

          return (
            <section key={cat.id} className="game-card rounded-3xl overflow-hidden">
              <div className="bg-[#1D4ED8] border-b-[2.5px] border-[#0F1D36] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2">
                <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
                  {cat.label}
                </h2>
                <span className="text-[11px] font-extrabold text-[#FBBF24]">
                  10 فريدة · 5 مكررة · 0 رفض
                </span>
              </div>

              <div className="p-3 sm:p-4 space-y-2.5">
                {round.roundPlayerIds.map((pid) => {
                  const answerKey = makeAnswerKey(pid, cat.id);
                  const entry = round.answers[answerKey];
                  const owner = playerById.get(pid);
                  if (!entry) return null;

                  const isOwnAnswer = pid === currentPlayerId;
                  const hostDecision = getEffectiveHostDecision(answerKey);
                  const isRejected =
                    !entry.isEmpty &&
                    (hostDecision === false || (hostDecision === null && !entry.startsWithLetter));

                  const dupGroup = entry.normalizedText
                    ? matchingGroups.get(entry.normalizedText)
                    : undefined;
                  const isMatchedDuplicate = Boolean(dupGroup && dupGroup.length >= 2);
                  const isManualDuplicate = !entry.isEmpty && getEffectiveManualDuplicate(answerKey);
                  const isEffectivelyDuplicate = !isRejected && (isManualDuplicate || isMatchedDuplicate);

                  const rowSurface = entry.isEmpty
                    ? 'bg-[#F5F7FA] border-[#0F1D36]/20'
                    : isRejected
                      ? 'bg-[#FEE2E2]/55 border-[#DC2626]'
                      : isEffectivelyDuplicate
                        ? 'bg-[#FEF3C7]/70 border-[#D97706]'
                        : 'bg-[#DCFCE7]/50 border-[#15803D]';

                  return (
                    <div
                      key={answerKey}
                      className={`rounded-2xl border-2 p-2.5 sm:p-3.5 flex items-center justify-between gap-2.5 sm:gap-3 ${rowSurface}`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                        <PlayerAvatar
                          avatarId={owner?.avatarId ?? 'bus_captain'}
                          size={40}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold text-[#263A5C]">
                            <span className="font-extrabold text-[#0F1D36]">
                              {owner?.name ?? 'لاعب'}
                            </span>
                            {isOwnAnswer && (
                              <span className="text-[#1D4ED8] font-extrabold">(إجابتك)</span>
                            )}
                            {!entry.isEmpty && !entry.startsWithLetter && (
                              <span className="inline-flex items-center gap-1 font-extrabold text-[#991B1B]">
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                لا تبدأ بـ {round.letter}
                              </span>
                            )}
                          </div>

                          <p
                            className={`mt-0.5 font-display text-base sm:text-lg font-extrabold break-words ${
                              entry.isEmpty
                                ? 'text-[#263A5C]/50 text-sm sm:text-base'
                                : isRejected
                                  ? 'text-[#991B1B] line-through decoration-2'
                                  : 'text-[#0F1D36]'
                            }`}
                          >
                            {entry.isEmpty ? 'لم يكتب إجابة' : entry.rawText}
                          </p>

                          {!entry.isEmpty && (
                            <p
                              className={`text-[11px] font-extrabold mt-0.5 inline-flex items-center gap-1 ${
                                isRejected
                                  ? 'text-[#991B1B]'
                                  : isEffectivelyDuplicate
                                    ? 'text-[#92400E]'
                                    : 'text-[#166534]'
                              }`}
                            >
                              {isRejected ? (
                                <>
                                  <XCircle className="w-3 h-3" aria-hidden="true" />
                                  <span>مرفوضة · 0 نقطة</span>
                                </>
                              ) : isEffectivelyDuplicate ? (
                                <>
                                  <Copy className="w-3 h-3" aria-hidden="true" />
                                  <span>
                                    {isManualDuplicate
                                      ? 'مكررة · 5 نقاط'
                                      : `متطابقة (${dupGroup!.length}) · 5 نقاط`}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                  <span>فريدة · 10 نقاط</span>
                                </>
                              )}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Host-Only Duplicate Toggle (م) + Reject Toggle (X) / Guest Live Badge */}
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.isEmpty ? (
                          <span className="rounded-xl bg-white border border-[#0F1D36]/20 px-2.5 py-1 text-xs font-mono-num font-extrabold text-[#263A5C]/60 whitespace-nowrap">
                            0
                          </span>
                        ) : isHost ? (
                          <>
                            <button
                              type="button"
                              disabled={finalizing}
                              aria-pressed={isEffectivelyDuplicate}
                              onClick={() => handleToggleDuplicate(answerKey, !isManualDuplicate)}
                              aria-label={
                                isManualDuplicate
                                  ? `إلغاء احتساب إجابة ${owner?.name ?? ''} في ${cat.label} كمكررة`
                                  : `احتساب إجابة ${owner?.name ?? ''} في ${cat.label} كمكررة: ${entry.rawText}`
                              }
                              title={
                                isManualDuplicate
                                  ? 'إلغاء اعتبارها مكررة'
                                  : isMatchedDuplicate
                                    ? 'متطابقة تلقائيًا (5 نقاط)'
                                    : 'احتساب الإجابة مكررة (5 نقاط)'
                              }
                              className={`w-11 h-11 rounded-2xl inline-flex items-center justify-center font-display font-extrabold text-base border-2 transition-all cursor-pointer disabled:opacity-60 ${
                                isManualDuplicate && !isRejected
                                  ? 'bg-[#FBBF24] text-[#0F1D36] border-[#0F1D36] shadow-[0_3px_0_#0F1D36]'
                                  : isMatchedDuplicate && !isRejected
                                    ? 'bg-[#FEF3C7] text-[#92400E] border-[#0F1D36] shadow-[0_2px_0_#0F1D36]'
                                    : 'bg-white hover:bg-[#FEF3C7] text-[#D97706] border-[#0F1D36]/40'
                              }`}
                            >
                              م
                            </button>
                            <button
                              type="button"
                              disabled={finalizing}
                              aria-pressed={isRejected}
                              onClick={() => handleVote(answerKey, isRejected)}
                              aria-label={
                                isRejected
                                  ? `إلغاء رفض إجابة ${owner?.name ?? ''} في ${cat.label}: ${entry.rawText}`
                                  : `رفض إجابة ${owner?.name ?? ''} في ${cat.label}: ${entry.rawText}`
                              }
                              title={isRejected ? 'إلغاء الرفض' : 'رفض الإجابة'}
                              className={`w-11 h-11 rounded-2xl inline-flex items-center justify-center border-2 transition-all cursor-pointer disabled:opacity-60 ${
                                isRejected
                                  ? 'bg-[#DC2626] text-white border-[#0F1D36] shadow-[0_3px_0_#0F1D36]'
                                  : 'bg-white hover:bg-[#FEE2E2] text-[#DC2626] border-[#0F1D36]/40'
                              }`}
                            >
                              <X className="w-5 h-5 stroke-[3]" aria-hidden="true" />
                            </button>
                          </>
                        ) : isRejected ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-extrabold whitespace-nowrap">
                            <span className="font-mono-num">0</span>
                          </span>
                        ) : isEffectivelyDuplicate ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs font-extrabold whitespace-nowrap">
                            <span dir="ltr" className="inline-block font-mono-num">+5</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#DCFCE7] border-2 border-[#15803D] text-[#166534] text-xs font-extrabold whitespace-nowrap">
                            <span dir="ltr" className="inline-block font-mono-num">+10</span>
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
        <div className="mt-6 flex justify-end pb-safe">
          <button
            type="button"
            data-testid="finalize-review-btn"
            disabled={finalizing}
            onClick={() => void handleFinalizeClick()}
            className="w-full sm:w-auto min-h-[54px] px-7 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-base sm:text-lg inline-flex items-center justify-center gap-2"
          >
            {finalizing ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                <span>جارٍ اعتماد النتائج...</span>
              </>
            ) : (
              <>
                <Check className="w-5 h-5 stroke-[3]" aria-hidden="true" />
                <span>اعتماد المراجعة وعرض النقاط</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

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
import { TrophyBadge } from './TrophyBadge.tsx';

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
  onOpenPlayerTitles?: (playerId: string, playerName: string) => void;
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
  onOpenPlayerTitles,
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

      {/* Review Summary Banner (Top buttons removed — finalize button sits cleanly at bottom after review) */}
      <section className="ticket-surface rounded-3xl p-5 sm:p-6 mb-5">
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
                : `انتهى مؤقت ${round.durationSec || 120} ثانية وتم إغلاق جميع الإجابات تلقائيًا`}
              {' · '}
              المقبولة:{' '}
              <strong className="font-mono-num text-emerald-700">{acceptedCount}</strong>
              {duplicateCount > 0 && (
                <>
                  {' · '}
                  المكررة:{' '}
                  <strong className="font-mono-num text-amber-700">{duplicateCount}</strong>
                </>
              )}
              {' · '}
              المرفوضة:{' '}
              <strong className="font-mono-num text-red-600">{rejectedCount}</strong>
            </p>
          </div>
        </div>

        {(!isHost || settlingAnswers) && (
          <div className="mt-4 pt-3.5 ticket-divider flex items-start gap-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
            {isHost ? (
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D4ED8]">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>جارٍ استلام آخر إجابات اللاعبين عبر الشبكة...</span>
              </p>
            ) : (
              <>
                <Crown className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  المضيف <strong className="text-[#0F1D36]">«{hostPlayer?.name ?? 'المضيف'}»</strong>{' '}
                  هو المسؤول فقط عن مراجعة واعتماد الإجابات الصحيحة الآن — يمكنك متابعة القرارات مباشرة
                  أدناه.
                </p>
              </>
            )}
          </div>
        )}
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
          const matchingGroups = matchingGroupsByCategory.get(cat.id) ?? new Map<string, string[]>();

          return (
            <section key={cat.id} className="ticket-surface rounded-3xl p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
                  {cat.label}
                </h2>
              </div>

              <div className="mt-3 divide-y divide-slate-100">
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

                  return (
                    <div
                      key={answerKey}
                      className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-2.5 sm:gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <PlayerAvatar
                          avatarId={owner?.avatarId ?? 'bus_captain'}
                          size={40}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-bold text-[#0F1D36]">
                              {owner?.name ?? 'لاعب'}
                            </span>
                            {owner && (
                              <TrophyBadge
                                badge={owner.titleBadge}
                                playerName={owner.name}
                                onClick={
                                  onOpenPlayerTitles
                                    ? () => onOpenPlayerTitles(owner.id, owner.name)
                                    : undefined
                                }
                                size="xs"
                              />
                            )}
                            {isOwnAnswer && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-bold text-[#1D4ED8]">إجابتك</span>
                              </>
                            )}
                            {isManualDuplicate && !isRejected && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                  مكررة (5 نقاط)
                                </span>
                              </>
                            )}
                            {!isManualDuplicate && isMatchedDuplicate && !isRejected && (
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
                            className={`mt-0.5 font-display text-lg font-extrabold break-words transition-colors ${
                              entry.isEmpty
                                ? 'text-slate-400 font-medium text-base'
                                : isRejected
                                  ? 'text-red-500/80 line-through decoration-2'
                                  : 'text-[#0F1D36]'
                            }`}
                          >
                            {entry.isEmpty ? 'لم يكتب إجابة (0 نقطة)' : entry.rawText}
                          </p>
                        </div>
                      </div>

                      {/* Host-Only Duplicate Toggle (م) + Reject Toggle (X) / Guest Live Status */}
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.isEmpty ? (
                          <span className="text-xs font-bold text-slate-400 whitespace-nowrap">
                            فارغة · 0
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
                              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full inline-flex items-center justify-center font-display font-black text-base transition-all touch-manipulation cursor-pointer disabled:opacity-60 ${
                                isManualDuplicate && !isRejected
                                  ? 'bg-amber-400 text-[#0F1D36] border-2 border-amber-600 shadow-sm ring-2 ring-amber-200'
                                  : isMatchedDuplicate && !isRejected
                                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-2 border-amber-400'
                                    : 'bg-white hover:bg-amber-50 text-amber-600 border-2 border-amber-400'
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
                              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full inline-flex items-center justify-center transition-all touch-manipulation cursor-pointer disabled:opacity-60 ${
                                isRejected
                                  ? 'bg-red-600 text-white border-2 border-red-700 shadow-sm ring-2 ring-red-200'
                                  : 'bg-white hover:bg-red-50 text-red-600 border-2 border-red-500'
                              }`}
                            >
                              <X className="w-5 h-5 stroke-[2.75]" aria-hidden="true" />
                            </button>
                          </>
                        ) : isRejected ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-bold whitespace-nowrap">
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            <span>مرفوضة</span>
                          </span>
                        ) : isEffectivelyDuplicate ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs sm:text-sm font-bold whitespace-nowrap">
                            <Copy className="w-4 h-4" aria-hidden="true" />
                            <span>مكررة</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs sm:text-sm font-bold whitespace-nowrap">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            <span>مقبولة</span>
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

      {/* Bottom Host Finalize Action (Single Finalize Button After Marking Right & Wrong) */}
      {isHost && (
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            data-testid="finalize-review-btn"
            disabled={finalizing}
            onClick={() => void handleFinalizeClick()}
            className="w-full sm:w-auto min-h-[50px] px-6 rounded-2xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2 btn-tactile disabled:opacity-70"
          >
            {finalizing ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                <span>جارٍ اعتماد النتائج واحتساب النقاط...</span>
              </>
            ) : (
              <>
                <Check className="w-5 h-5" aria-hidden="true" />
                <span>اعتماد المراجعة وعرض النقاط</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

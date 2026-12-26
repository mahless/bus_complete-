import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Send,
  Trophy,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  QUESTION_CATEGORY_LABEL_MAP,
  QUESTION_TYPE_LABEL_MAP,
} from '../data/questions/types.ts';
import {
  CHALLENGE_POINTS,
  evaluateChallengeAnswerHint,
  getNextPendingSubmission,
  sortChallengeSubmissions,
} from '../engine/challenges.ts';
import type { ActiveChallenge, PublicRoomState } from '../engine/types.ts';
import { soundFx } from '../services/soundFx.ts';
import { PlayerAvatar } from './Avatars.tsx';
import { HostClaimBanner } from './HostClaimBanner.tsx';

interface SurpriseChallengeScreenProps {
  room: PublicRoomState;
  challenge: ActiveChallenge;
  currentPlayerId: string;
  serverOffsetMs: number;
  onSubmitAnswer: (answer: string) => void;
  onReviewSubmission: (playerId: string, approve: boolean) => void;
  onCloseNoWinner: () => void;
  onDismiss: () => void;
  onClaimHost: () => void;
}

export const SurpriseChallengeScreen: React.FC<SurpriseChallengeScreenProps> = ({
  room,
  challenge,
  currentPlayerId,
  serverOffsetMs,
  onSubmitAnswer,
  onReviewSubmission,
  onCloseNoWinner,
  onDismiss,
  onClaimHost,
}) => {
  const isHost = room.hostId === currentPlayerId;
  const isResolved = challenge.status === 'resolved';
  const [answerDraft, setAnswerDraft] = useState('');
  const [showAnswerKey, setShowAnswerKey] = useState(false);
  const [showRevealIntro, setShowRevealIntro] = useState(true);
  const [busySubmit, setBusySubmit] = useState(false);
  const [winnerModalChallengeId, setWinnerModalChallengeId] = useState<string | null>(null);
  const alertedIdRef = useRef<string | null>(null);
  const winAlertedIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Play surprise alert & show brief exciting reveal banner once per challenge
  useEffect(() => {
    if (alertedIdRef.current !== challenge.id) {
      alertedIdRef.current = challenge.id;
      setAnswerDraft('');
      setBusySubmit(false);
      setShowAnswerKey(false);
      setShowRevealIntro(challenge.status === 'active');
      if (challenge.status === 'active') {
        soundFx.playChallengeAlert();
      }
    }
  }, [challenge.id, challenge.status]);

  useEffect(() => {
    if (!showRevealIntro) return;
    const timer = setTimeout(() => {
      setShowRevealIntro(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [showRevealIntro]);

  useEffect(() => {
    if (isResolved && challenge.winnerPlayerId && winAlertedIdRef.current !== challenge.id) {
      winAlertedIdRef.current = challenge.id;
      soundFx.playChallengeWin();
      setWinnerModalChallengeId(challenge.id);
    }
  }, [challenge.id, challenge.winnerPlayerId, isResolved]);

  useEffect(() => {
    if (!winnerModalChallengeId) return;
    const timer = window.setTimeout(() => {
      setWinnerModalChallengeId(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [winnerModalChallengeId]);

  const orderedSubmissions = useMemo(
    () => sortChallengeSubmissions(challenge.submissions),
    [challenge.submissions],
  );

  const mySubmission = useMemo(
    () => orderedSubmissions.find((s) => s.playerId === currentPlayerId) ?? null,
    [orderedSubmissions, currentPlayerId],
  );

  const nextPending = useMemo(() => getNextPendingSubmission(challenge), [challenge]);

  const standings = useMemo(
    () => [...room.players].sort((a, b) => b.totalScore - a.totalScore),
    [room.players],
  );

  // Reset optimistic submit flag when our submission arrives
  useEffect(() => {
    if (mySubmission) {
      setBusySubmit(false);
    }
  }, [mySubmission]);

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = answerDraft.trim();
    if (!trimmed || mySubmission || isResolved || busySubmit) return;
    setBusySubmit(true);
    onSubmitAnswer(trimmed);
  };

  const handleSelectOption = (option: string) => {
    if (mySubmission || isResolved || busySubmit) return;
    setBusySubmit(true);
    onSubmitAnswer(option);
  };

  const categoryLabel = QUESTION_CATEGORY_LABEL_MAP[challenge.question.category];
  const typeLabel = QUESTION_TYPE_LABEL_MAP[challenge.question.type];

  if (showRevealIntro && !isResolved) {
    return (
      <div
        className="mx-auto w-full max-w-2xl px-4 py-10 sm:py-16 animate-view-enter"
        data-testid="challenge-intro"
      >
        <section className="rounded-3xl bg-[#FBBF24] border-[3px] border-[#0F1D36] p-8 sm:p-10 text-center shadow-[0_8px_0_#0F1D36]">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-[#0F1D36] text-[#FBBF24] border-2 border-[#0F1D36] flex items-center justify-center mb-4">
            <Zap className="w-9 h-9" aria-hidden="true" />
          </div>
          <p className="text-sm font-extrabold text-[#0F1D36]">
            توقف لحظة... حدث خاص بين الجولات!
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#0F1D36] mt-1">
            تحدٍ مفاجئ!
          </h1>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-2xl bg-white border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] px-4 py-1.5 font-display font-extrabold text-base text-[#1D4ED8]">
            <span>{categoryLabel}</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono-num">+{CHALLENGE_POINTS}</span>
            <span>نقطة</span>
          </p>
          <p className="mt-3 text-sm font-bold text-[#0F1D36]">
            أول لاعب يرسل إجابة صحيحة ويعتمدها المضيف يفوز بالجائزة
          </p>
          <button
            type="button"
            onClick={() => setShowRevealIntro(false)}
            className="mt-5 min-h-[46px] px-6 rounded-2xl game-btn game-btn-blue font-display text-base font-extrabold"
          >
            عرض السؤال الآن
          </button>
        </section>
      </div>
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-4xl px-3.5 sm:px-6 py-4 sm:py-6 animate-view-enter"
      data-testid="surprise-challenge-screen"
    >
      <HostClaimBanner
        room={room}
        currentPlayerId={currentPlayerId}
        serverOffsetMs={serverOffsetMs}
        onClaimHost={onClaimHost}
      />

      {/* Challenge Header & Question Card */}
      <section className="game-card rounded-3xl overflow-hidden mb-5">
        <div className="bg-[#FBBF24] border-b-[2.5px] border-[#0F1D36] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#0F1D36] text-[#FBBF24] flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-extrabold text-[#0F1D36] leading-tight">
                تحدٍ مفاجئ · {categoryLabel}
              </h1>
              <p className="text-[11px] sm:text-xs font-extrabold text-[#0F1D36]/80 truncate">
                {typeLabel} · أسرع إجابة صحيحة معتمدة تفوز
              </p>
            </div>
          </div>

          <div
            dir="ltr"
            className="shrink-0 rounded-xl bg-[#0F1D36] text-[#FBBF24] border-2 border-[#0F1D36] px-3 py-1 font-mono-num text-sm sm:text-base font-extrabold"
          >
            +{CHALLENGE_POINTS}
          </div>
        </div>

        <div className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="font-display text-xl sm:text-2xl font-extrabold text-[#0F1D36] leading-snug">
              {challenge.question.question}
            </p>
            {challenge.question.targetLetter && (
              <span
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl game-cube font-display text-2xl sm:text-3xl font-extrabold flex items-center justify-center shrink-0"
                aria-label={`حرف ${challenge.question.targetLetter}`}
              >
                {challenge.question.targetLetter}
              </span>
            )}
          </div>

          {/* Winner / Closed Banner */}
          {isResolved && (
            <div
              className={`mt-4 rounded-2xl border-[2.5px] p-4 ${
                challenge.winnerPlayerId
                  ? 'bg-[#DCFCE7] border-[#15803D] text-[#166534]'
                  : 'bg-[#EFF6FF] border-[#0F1D36] text-[#0F1D36]'
              }`}
              data-testid="challenge-result-banner"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border-2 border-[#0F1D36] ${
                      challenge.winnerPlayerId
                        ? 'bg-[#15803D] text-white'
                        : 'bg-white text-[#263A5C]'
                    }`}
                  >
                    {challenge.winnerPlayerId ? (
                      <Trophy className="w-6 h-6" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-6 h-6" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-extrabold leading-tight">
                      {challenge.winnerPlayerId ? (
                        <>
                          فاز {challenge.winnerPlayerName} بـ{' '}
                          <span dir="ltr" className="inline-block font-mono-num">
                            +{challenge.pointsAwarded}
                          </span>{' '}
                          نقطة!
                        </>
                      ) : (
                        'انتهى التحدي بدون فائز (0 نقطة)'
                      )}
                    </h2>
                    <p className="text-xs sm:text-sm font-extrabold opacity-90 mt-0.5">
                      الإجابة الصحيحة هي: {challenge.question.correctAnswer}
                    </p>
                  </div>
                </div>

                {isHost ? (
                  <button
                    type="button"
                    onClick={onDismiss}
                    className="shrink-0 min-h-[46px] px-5 rounded-2xl game-btn game-btn-blue font-display font-extrabold text-sm inline-flex items-center justify-center gap-2"
                  >
                    <span>متابعة وعرض الترتيب</span>
                    <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                ) : (
                  <span className="text-xs font-extrabold text-[#163A9E]">
                    بانتظار المضيف لمتابعة المباراة...
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Player Answer Input Area */}
          {!isResolved && (
            <div className="mt-5">
              {mySubmission ? (
                <div
                  className={`rounded-2xl border-2 p-4 flex items-center justify-between gap-3 ${
                    mySubmission.status === 'rejected'
                      ? 'bg-[#FEE2E2] border-[#DC2626] text-[#991B1B]'
                      : 'bg-[#EFF6FF] border-[#0F1D36] text-[#0F1D36]'
                  }`}
                  data-testid="my-challenge-submission"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold opacity-85">
                      {mySubmission.status === 'rejected'
                        ? 'رفض المضيف إجابتك — ينتقل حق الفوز لأسرع إجابة صحيحة تالية'
                        : 'تم إرسال إجابتك بنجاح — بانتظار اعتماد المضيف'}
                    </p>
                    <p className="font-display text-base sm:text-lg font-extrabold mt-0.5 truncate">
                      {mySubmission.answer}
                    </p>
                  </div>
                  <div className="shrink-0 text-center bg-white border-2 border-[#0F1D36] rounded-xl px-3 py-1.5">
                    <p className="text-[10px] font-extrabold text-[#263A5C]">ترتيبك</p>
                    <p className="font-mono-num text-lg font-extrabold text-[#1D4ED8]">
                      #{mySubmission.order}
                    </p>
                  </div>
                </div>
              ) : challenge.question.type === 'multiple_choice' && challenge.question.options ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {challenge.question.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busySubmit}
                      onClick={() => handleSelectOption(opt)}
                      className="min-h-[54px] px-4 py-3 rounded-2xl game-btn bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#0F1D36] font-display font-extrabold text-base text-center"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              ) : (
                <form onSubmit={handleSendText} className="flex items-stretch gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={answerDraft}
                    onChange={(e) => setAnswerDraft(e.target.value)}
                    placeholder="اكتب إجابتك بسرعة وأرسلها..."
                    autoComplete="off"
                    maxLength={100}
                    className="flex-1 min-w-0 min-h-[50px] px-4 rounded-2xl border-[2.5px] border-[#0F1D36] bg-white text-[#0F1D36] text-base font-extrabold placeholder:text-[#263A5C]/45 placeholder:font-medium focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!answerDraft.trim() || busySubmit}
                    className="shrink-0 min-h-[50px] px-5 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-sm sm:text-base inline-flex items-center gap-1.5"
                  >
                    <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>إرسال</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Submissions Queue & Host Approval Panel */}
        <section className="lg:col-span-2 game-card rounded-3xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-[#DBEAFE]">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F1D36] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
              <span>الإجابات الواردة ({orderedSubmissions.length})</span>
            </h2>

            {isHost && !isResolved && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAnswerKey((v) => !v)}
                  className="min-h-[36px] px-3 rounded-xl game-btn game-btn-white text-xs font-extrabold inline-flex items-center gap-1"
                >
                  {showAnswerKey ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>إخفاء الحل</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      <span>إظهار الحل</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onCloseNoWinner}
                  className="min-h-[36px] px-3 rounded-xl bg-white border-2 border-[#0F1D36] text-[#0F1D36] hover:bg-[#EFF6FF] text-xs font-extrabold"
                >
                  إنهاء بدون فائز
                </button>
              </div>
            )}
          </div>

          {/* Host-Only Answer Key Reference (hidden by default) */}
          {isHost && !isResolved && showAnswerKey && (
            <div className="mt-3 rounded-2xl bg-[#FEF3C7] border-2 border-[#0F1D36] px-3.5 py-2.5 text-xs sm:text-sm">
              <p className="font-extrabold text-[#0F1D36]">
                الإجابة الصحيحة (للمضيف فقط):{' '}
                <span className="text-[#166534]">{challenge.question.correctAnswer}</span>
              </p>
              {challenge.question.acceptedAnswers &&
                challenge.question.acceptedAnswers.length > 1 && (
                  <p className="mt-1 text-[11px] font-bold text-[#263A5C] leading-relaxed">
                    أمثلة مقبولة:{' '}
                    {challenge.question.acceptedAnswers.slice(0, 8).join('، ')}
                    {challenge.question.acceptedAnswers.length > 8 ? '، ...' : ''}
                  </p>
                )}
            </div>
          )}

          {orderedSubmissions.length === 0 ? (
            <div className="py-8 text-center text-sm font-bold text-[#263A5C]">
              بانتظار وصول أول إجابة من اللاعبين...
            </div>
          ) : (
            <ul className="mt-3 space-y-2.5" data-testid="challenge-submissions-list">
              {orderedSubmissions.map((sub) => {
                const isNextContender = !isResolved && nextPending?.playerId === sub.playerId;
                const hint = isHost
                  ? evaluateChallengeAnswerHint(challenge.question, sub.answer)
                  : null;
                return (
                  <li
                    key={sub.playerId}
                    className={`rounded-2xl border-2 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      sub.status === 'approved'
                        ? 'bg-[#DCFCE7] border-[#15803D]'
                        : sub.status === 'rejected'
                          ? 'bg-[#FEE2E2]/65 border-[#DC2626] opacity-80'
                          : isNextContender
                            ? 'bg-[#EFF6FF] border-[#0F1D36] shadow-[0_3px_0_#1D4ED8]'
                            : 'bg-white border-[#0F1D36]/30'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-[#0F1D36] text-[#FBBF24] font-mono-num text-xs font-extrabold flex items-center justify-center shrink-0">
                        #{sub.order}
                      </span>
                      <PlayerAvatar avatarId={sub.avatarId} size={36} />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[#263A5C] flex items-center gap-1.5 flex-wrap">
                          <span className="truncate">{sub.playerName}</span>
                          {isNextContender && (
                            <span className="text-[10px] font-extrabold text-[#1D4ED8]">
                              · الأسرع
                            </span>
                          )}
                          {hint === 'exact' && isHost && sub.status === 'pending' && (
                            <span className="text-[10px] font-extrabold text-[#166534]">
                              · مطابقة للحل
                            </span>
                          )}
                          {hint === 'close' && isHost && sub.status === 'pending' && (
                            <span className="text-[10px] font-extrabold text-[#92400E]">
                              · قريبة من الحل
                            </span>
                          )}
                        </p>
                        <p className="font-display text-sm sm:text-base font-extrabold text-[#0F1D36] break-words">
                          {sub.answer}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 justify-end">
                      {sub.status === 'approved' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#166534]">
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          <span>فائز</span>
                          <span dir="ltr" className="font-mono-num">+{CHALLENGE_POINTS}</span>
                        </span>
                      ) : sub.status === 'rejected' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#991B1B]">
                          <XCircle className="w-4 h-4" aria-hidden="true" />
                          <span>مرفوضة</span>
                        </span>
                      ) : isHost && !isResolved ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onReviewSubmission(sub.playerId, true)}
                            aria-label={`اعتماد إجابة ${sub.playerName}`}
                            className="min-h-[40px] px-3 rounded-xl game-btn bg-[#15803D] hover:bg-[#166534] text-white text-xs font-extrabold inline-flex items-center gap-1"
                          >
                            <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                            <span>اعتماد</span>
                            <span dir="ltr" className="font-mono-num">+{CHALLENGE_POINTS}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onReviewSubmission(sub.playerId, false)}
                            aria-label={`رفض إجابة ${sub.playerName}`}
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl game-btn bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1"
                          >
                            <X className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                            <span>رفض</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-xs font-extrabold text-[#263A5C]">قيد المراجعة</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Live Standings Snapshot */}
        <section className="game-card rounded-3xl p-4 sm:p-5">
          <h2 className="font-display text-base font-extrabold text-[#0F1D36] pb-3 border-b-2 border-[#DBEAFE]">
            الترتيب المباشر
          </h2>
          <ol className="mt-3 space-y-2" data-testid="challenge-standings">
            {standings.map((p, idx) => {
              const isWinner = challenge.winnerPlayerId === p.id;
              return (
                <li
                  key={p.id}
                  className="rounded-xl bg-[#EFF6FF] border-2 border-[#0F1D36]/15 p-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-num text-xs font-extrabold text-[#163A9E] w-5 shrink-0">
                      #{idx + 1}
                    </span>
                    <PlayerAvatar avatarId={p.avatarId} size={32} />
                    <span className="text-sm font-extrabold text-[#0F1D36] truncate">
                      {p.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isWinner && (
                      <span dir="ltr" className="font-mono-num text-xs font-extrabold text-[#166534]">
                        +{CHALLENGE_POINTS}
                      </span>
                    )}
                    <span className="font-mono-num text-base font-extrabold text-[#1D4ED8]">
                      {p.totalScore}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {/* Portaled 20-Point Winner Modal (elevated toward top with backdrop blur, 5s auto-dismiss) */}
      {typeof document !== 'undefined' &&
        isResolved &&
        challenge.winnerPlayerId &&
        winnerModalChallengeId === challenge.id &&
        createPortal(
          (() => {
            const winnerPlayer = room.players.find((p) => p.id === challenge.winnerPlayerId) ?? null;
            return (
              <div
                role="dialog"
                aria-modal="true"
                aria-live="assertive"
                data-testid="challenge-winner-modal"
                onClick={() => setWinnerModalChallengeId(null)}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-[#0F1D36]/50 backdrop-blur-md px-4 pt-[12vh] sm:pt-[16vh] pb-6 overflow-y-auto"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-sm rounded-3xl bg-white border-[3px] border-[#0F1D36] shadow-[0_8px_0_#0F1D36] p-6 sm:p-7 text-center animate-pop-in"
                >
                  <div className="mx-auto w-16 h-16 rounded-2xl bg-[#FBBF24] border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] text-[#0F1D36] flex items-center justify-center mb-3">
                    <Trophy className="w-8 h-8" aria-hidden="true" />
                  </div>

                  <div
                    data-testid="challenge-winner-name-frame"
                    className="mt-2 mx-auto inline-flex items-center justify-center gap-2.5 rounded-2xl border-[2.5px] border-[#0F1D36] bg-[#DBEAFE] px-5 py-2.5 shadow-[0_3px_0_#1D4ED8] max-w-full"
                  >
                    {winnerPlayer && <PlayerAvatar avatarId={winnerPlayer.avatarId} size={36} />}
                    <span className="font-display text-xl sm:text-2xl font-extrabold text-[#0F1D36] truncate">
                      {challenge.winnerPlayerName ?? winnerPlayer?.name ?? 'الفائز'}
                    </span>
                  </div>

                  <div className="mt-4">
                    <span
                      dir="rtl"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#FBBF24] border-2 border-[#0F1D36] text-[#0F1D36] px-4 py-1.5 shadow-[0_2px_0_#0F1D36]"
                    >
                      <span dir="ltr" className="inline-block font-mono-num text-xl font-extrabold">
                        {'\u2066'}+{challenge.pointsAwarded || CHALLENGE_POINTS}{'\u2069'}
                      </span>
                      <span className="font-display text-sm font-extrabold">
                        نقطة
                      </span>
                    </span>
                  </div>

                  <p className="mt-4 text-sm font-extrabold text-[#0F1D36] leading-relaxed">
                    الإجابة الصحيحة هي:{' '}
                    <span className="text-[#166534]">{challenge.question.correctAnswer}</span>
                  </p>
                </div>
              </div>
            );
          })(),
          document.body,
        )}
    </div>
  );
};

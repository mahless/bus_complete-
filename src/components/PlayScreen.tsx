import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, OctagonAlert, Save } from 'lucide-react';
import { doesAnswerStartWithLetter } from '../engine/arabic.ts';
import type { Category, PublicRoomState } from '../engine/types.ts';
import { makeAnswerKey } from '../engine/voting.ts';
import { loadRoundDrafts, saveRoundDrafts } from '../services/sessionStorage.ts';
import { soundFx } from '../services/soundFx.ts';

interface PlayScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  /** When true (e.g. Firestore mode), syncAnswers only updates RAM with zero network writes so it runs on every keystroke. */
  syncImmediately?: boolean;
  onSyncAnswers: (answers: Record<string, string>, roundNumber?: number) => void;
  onTriggerAutobus: (answers: Record<string, string>) => void;
}

interface RoundTimerBadgeProps {
  endsAt: number;
  durationSec: number;
  serverOffsetMs: number;
  onExpiredChange: (expired: boolean) => void;
}

/**
 * Isolated countdown timer component so 1-second ticks never re-render category inputs on low-end phones.
 */
const RoundTimerBadge: React.FC<RoundTimerBadgeProps> = React.memo(
  ({ endsAt, durationSec, serverOffsetMs, onExpiredChange }) => {
    const [remainingSec, setRemainingSec] = useState<number>(() => {
      const nowServer = Date.now() + serverOffsetMs;
      return Math.max(0, Math.ceil((endsAt - nowServer) / 1000));
    });

    const lastWarnSecRef = useRef<number>(999);
    const expiredSentRef = useRef<boolean>(false);

    useEffect(() => {
      lastWarnSecRef.current = 999;
      expiredSentRef.current = false;

      const updateTick = () => {
        const nowServer = Date.now() + serverOffsetMs;
        const secs = Math.max(0, Math.ceil((endsAt - nowServer) / 1000));
        setRemainingSec((prev) => (prev === secs ? prev : secs));
        if (secs > 0 && secs <= 10 && secs < lastWarnSecRef.current) {
          lastWarnSecRef.current = secs;
          soundFx.playTickWarning();
        }
        if (secs <= 0 && !expiredSentRef.current) {
          expiredSentRef.current = true;
          onExpiredChange(true);
        }
      };

      updateTick();
      const interval = setInterval(updateTick, 500);
      return () => clearInterval(interval);
    }, [endsAt, serverOffsetMs, onExpiredChange]);

    const minutes = Math.floor(remainingSec / 60);
    const seconds = remainingSec % 60;
    const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    const progressRatio = Math.max(0, Math.min(1, remainingSec / Math.max(1, durationSec)));
    const isUrgent = remainingSec <= 30;
    const circumference = 2 * Math.PI * 38;

    return (
      <div className="flex flex-col items-center shrink-0">
        <div className="relative w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
          <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="44" cy="44" r="38" fill="none" stroke="#E2E8F0" strokeWidth="7" />
            <circle
              cx="44"
              cy="44"
              r="38"
              fill="none"
              stroke={isUrgent ? '#DC2626' : '#1D4ED8'}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progressRatio)}
            />
          </svg>
          <span
            data-testid="round-timer-display"
            className={`absolute font-mono-num text-lg sm:text-xl font-bold ${
              isUrgent ? 'text-red-600' : 'text-[#0F1D36]'
            }`}
          >
            {formattedTime}
          </span>
        </div>
        <span className="text-[11px] font-bold text-slate-500 mt-0.5">
          {isUrgent ? 'أسرع الآن!' : 'الوقت المتبقي'}
        </span>
      </div>
    );
  },
);

interface CategoryInputCardProps {
  cat: Category;
  index: number;
  letter: string;
  value: string;
  isLocked: boolean;
  isLast: boolean;
  onChange: (categoryId: string, value: string) => void;
  onBlur: () => void;
}

/**
 * Memoized category input card so typing in one field does not re-render sibling inputs on budget mobile CPUs.
 */
const CategoryInputCard: React.FC<CategoryInputCardProps> = React.memo(
  ({ cat, index, letter, value, isLocked, isLast, onChange, onBlur }) => {
    const trimmed = value.trim();
    const matchesLetter = trimmed.length > 0 && doesAnswerStartWithLetter(trimmed, letter);
    const mismatchLetter = trimmed.length > 0 && !matchesLetter;

    return (
      <div
        className={`ticket-surface rounded-2xl p-2.5 sm:p-4 min-w-0 ${
          matchesLetter
            ? 'border-emerald-500/60 bg-emerald-50/20'
            : mismatchLetter
              ? 'border-amber-400 bg-amber-50/30'
              : ''
        }`}
      >
        <div className="flex items-center justify-between gap-1.5 mb-1.5 sm:mb-2 min-w-0">
          <label
            htmlFor={`answer-input-${cat.id}`}
            className="font-display text-sm sm:text-base font-extrabold text-[#0F1D36] flex items-center gap-1.5 sm:gap-2 min-w-0"
          >
            <span className="font-mono-num text-[11px] sm:text-xs font-bold text-slate-400 shrink-0">
              {String(index + 1).padStart(2, '0')}
            </span>
            <span className="truncate">{cat.label}</span>
          </label>
          {matchesLetter && (
            <span
              title={`يبدأ بحرف ${letter}`}
              aria-label={`يبدأ بحرف ${letter}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0"
            >
              <CheckCircle2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">يبدأ بحرف {letter}</span>
            </span>
          )}
          {mismatchLetter && (
            <span
              title={`لا يبدأ بحرف ${letter}`}
              aria-label={`لا يبدأ بحرف ${letter}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 shrink-0"
            >
              <AlertCircle className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">لا يبدأ بحرف {letter}</span>
            </span>
          )}
        </div>

        <input
          id={`answer-input-${cat.id}`}
          type="text"
          maxLength={60}
          disabled={isLocked}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint={isLast ? 'done' : 'next'}
          placeholder={`اكتب ${cat.label}...`}
          value={value}
          onChange={(e) => onChange(cat.id, e.target.value)}
          onBlur={onBlur}
          className="w-full min-h-[44px] sm:min-h-[48px] px-2.5 sm:px-4 rounded-xl border-2 border-slate-200 bg-white text-[#0F1D36] text-base font-bold placeholder:text-xs sm:placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
        />
      </div>
    );
  },
);

export const PlayScreen: React.FC<PlayScreenProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  syncImmediately = false,
  onSyncAnswers,
  onTriggerAutobus,
}) => {
  const round = room.currentRound;
  const roundKey = round ? `${room.code}_${round.roundNumber}` : '';
  const roundNumber = round?.roundNumber ?? 0;

  // Initialize local draft answers from server state merged with localStorage backup (so refresh never loses answers)
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    if (!round) return {};
    const localBackup = loadRoundDrafts(room.code, round.roundNumber);
    const merged: Record<string, string> = {};
    for (const cat of room.settings.categories) {
      const serverEntry = round.answers[makeAnswerKey(currentPlayerId, cat.id)];
      const serverText = serverEntry?.rawText ?? '';
      const localText = localBackup[cat.id] ?? '';
      merged[cat.id] = localText.length >= serverText.length ? localText : serverText;
    }
    return merged;
  });

  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [timerExpired, setTimerExpired] = useState(false);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const dirtyRef = useRef(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSyncAnswersRef = useRef(onSyncAnswers);
  onSyncAnswersRef.current = onSyncAnswers;
  const roomCodeRef = useRef(room.code);
  roomCodeRef.current = room.code;
  const roundNumberRef = useRef(roundNumber);
  roundNumberRef.current = roundNumber;

  const flushAllNow = useCallback((forceNetwork = false) => {
    if (storageTimerRef.current) {
      clearTimeout(storageTimerRef.current);
      storageTimerRef.current = null;
    }
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const rNum = roundNumberRef.current;
    if (rNum <= 0) return;
    const latest = answersRef.current;
    if (dirtyRef.current || forceNetwork) {
      saveRoundDrafts(roomCodeRef.current, rNum, latest);
      onSyncAnswersRef.current(latest, rNum);
      dirtyRef.current = false;
    }
  }, []);

  // Reset answers when round changes
  useEffect(() => {
    if (!round) return;
    const localBackup = loadRoundDrafts(room.code, round.roundNumber);
    const merged: Record<string, string> = {};
    for (const cat of room.settings.categories) {
      const serverEntry = round.answers[makeAnswerKey(currentPlayerId, cat.id)];
      const serverText = serverEntry?.rawText ?? '';
      const localText = localBackup[cat.id] ?? '';
      merged[cat.id] = localText.length >= serverText.length ? localText : serverText;
    }
    answersRef.current = merged;
    setAnswers(merged);
    setSubmitting(false);
    setTimerExpired(false);
    dirtyRef.current = false;

    const hasAny = Object.values(merged).some((v) => v.trim().length > 0);
    setHasSavedDraft(hasAny);
    // Sync any recovered local drafts immediately to the active client
    if (hasAny) {
      onSyncAnswersRef.current(merged, round.roundNumber);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey]);

  // Flush pending answers on backgrounding, pagehide, OR unmount (crucial when another player locks the round!)
  useEffect(() => {
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        flushAllNow(true);
      }
    };
    const handlePageHide = () => {
      flushAllNow(true);
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
      // Always flush latest typed answers on unmount so zero characters are lost when switching to ReviewScreen
      flushAllNow(true);
    };
  }, [flushAllNow]);

  const isLocked = !round || round.status !== 'playing' || timerExpired;
  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;

  const handleFieldChange = useCallback(
    (categoryId: string, value: string) => {
      if (isLockedRef.current) return;
      const next = { ...answersRef.current, [categoryId]: value };
      answersRef.current = next;
      dirtyRef.current = true;
      setAnswers(next);
      setHasSavedDraft(true);

      // Debounce synchronous localStorage write (220ms) to keep typing buttery smooth on low-end phones
      if (storageTimerRef.current) clearTimeout(storageTimerRef.current);
      storageTimerRef.current = setTimeout(() => {
        storageTimerRef.current = null;
        if (roundNumberRef.current > 0) {
          saveRoundDrafts(roomCodeRef.current, roundNumberRef.current, answersRef.current);
        }
      }, 220);

      if (syncImmediately) {
        // Firestore mode buffers strictly in RAM (zero network/DB writes per keystroke)
        onSyncAnswersRef.current(next, roundNumberRef.current);
      } else {
        // WebSocket mode uses a crisp 250ms debounce + guaranteed flush on blur/unmount
        if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
        syncTimerRef.current = setTimeout(() => {
          syncTimerRef.current = null;
          onSyncAnswersRef.current(answersRef.current, roundNumberRef.current);
          dirtyRef.current = false;
        }, 250);
      }
    },
    [syncImmediately],
  );

  const handleBlurFlush = useCallback(() => {
    if (isLockedRef.current) return;
    flushAllNow(false);
  }, [flushAllNow]);

  const handleExpiredChange = useCallback(
    (expired: boolean) => {
      setTimerExpired(expired);
      if (expired) {
        flushAllNow(true);
      }
    },
    [flushAllNow],
  );

  const filledCount = useMemo(() => {
    return room.settings.categories.filter((c) => (answers[c.id] ?? '').trim().length > 0).length;
  }, [answers, room.settings.categories]);

  if (!round) return null;

  const totalCategories = room.settings.categories.length;

  const handleAutobusClick = () => {
    if (isLocked || submitting || filledCount === 0) return;
    setSubmitting(true);
    flushAllNow(false);
    soundFx.playAutobusBuzzer();
    onTriggerAutobus(answersRef.current);
    // Reset submitting in case server rejects (e.g. empty error)
    setTimeout(() => setSubmitting(false), 1200);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-3 sm:px-6 pt-3 sm:pt-4 pb-24 sm:pb-12 animate-view-enter">
      {/* Hero Round Letter & Server-Authoritative Timer Banner */}
      <section className="ticket-surface rounded-3xl p-3.5 sm:p-6 mb-3.5 sm:mb-5 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-4 sm:gap-5">
          {/* Sculpted Giant Arabic Letter Plaque */}
          <div
            data-testid="round-letter-tile"
            className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-amber-400 border-2 border-[#0F1D36] shadow-[0_4px_0_#0F1D36] flex items-center justify-center shrink-0 select-none"
          >
            <span className="font-display text-5xl sm:text-6xl font-black text-[#0F1D36] leading-none">
              {round.letter}
            </span>
          </div>
          <div>
            <p className="text-xs sm:text-sm font-bold text-slate-500">
              الجولة {round.roundNumber} من {room.settings.totalRounds}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-black text-[#0F1D36] mt-0.5">
              حرف الجولة: {round.letter}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 flex items-center gap-2">
              <span>
                أجبت على <strong className="font-mono-num text-[#0F1D36]">{filledCount}</strong> من{' '}
                <strong className="font-mono-num text-[#0F1D36]">{totalCategories}</strong>
              </span>
              {hasSavedDraft && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    محفوظ تلقائيًا
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Isolated Visual Circular Timer */}
        <RoundTimerBadge
          endsAt={round.endsAt}
          durationSec={round.durationSec}
          serverOffsetMs={serverOffsetMs}
          onExpiredChange={handleExpiredChange}
        />
      </section>

      {/* Category Answer Cards Grid (2 side-by-side columns on mobile & desktop) */}
      <section aria-label="حقول الإجابات">
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
          {room.settings.categories.map((cat, idx) => (
            <CategoryInputCard
              key={cat.id}
              cat={cat}
              index={idx}
              letter={round.letter}
              value={answers[cat.id] ?? ''}
              isLocked={isLocked}
              isLast={idx === totalCategories - 1}
              onChange={handleFieldChange}
              onBlur={handleBlurFlush}
            />
          ))}
        </div>
      </section>

      {/* Desktop Inline Buzzer & Mobile Sticky Bottom Action Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-white border-t border-slate-200 sm:static sm:bg-transparent sm:border-0 sm:p-0 sm:mt-6">
        <div className="mx-auto max-w-5xl flex items-center justify-between gap-3">
          <div className="hidden sm:block text-sm text-slate-600">
            أول لاعب يضغط الزر يوقف الجولة فورًا ويقفل الإجابات عند الجميع.
          </div>
          <button
            type="button"
            onClick={handleAutobusClick}
            disabled={isLocked || submitting || filledCount === 0}
            className="w-full sm:w-auto sm:min-w-[280px] min-h-[50px] px-6 rounded-2xl bg-amber-400 hover:bg-amber-300 text-[#0F1D36] font-display font-black text-base sm:text-lg flex items-center justify-center gap-2.5 whitespace-nowrap btn-tactile"
          >
            <OctagonAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              {isLocked
                ? 'تم إغلاق الجولة...'
                : submitting
                  ? 'جارٍ إيقاف الجولة...'
                  : 'أوتوبيس كومبليت!'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

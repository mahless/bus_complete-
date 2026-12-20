import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, OctagonAlert, Save, Sparkles } from 'lucide-react';
import {
  doesAnswerStartWithLetter,
  getSecureRandomInt,
  PLAYABLE_ARABIC_LETTERS,
} from '../engine/arabic.ts';
import type { Category, PublicRoomState } from '../engine/types.ts';
import { makeAnswerKey } from '../engine/voting.ts';
import { useVisualViewportLock } from '../hooks/useVisualViewportLock.ts';
import { loadRoundDrafts, saveRoundDrafts } from '../services/sessionStorage.ts';
import { soundFx } from '../services/soundFx.ts';

const LETTER_DRAW_DURATION_MS = 4000;
const LETTER_REVEAL_HOLD_MS = 800;
const DRAW_STEP_COUNT = 16;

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
 * Clamped to `durationSec` so the 3-second letter draw buffer holds cleanly at 02:30 before counting down.
 */
const RoundTimerBadge: React.FC<RoundTimerBadgeProps> = React.memo(
  ({ endsAt, durationSec, serverOffsetMs, onExpiredChange }) => {
    const safeDuration = Math.max(1, durationSec || 120);

    const [remainingSec, setRemainingSec] = useState<number>(() => {
      const nowServer = Date.now() + serverOffsetMs;
      return Math.min(safeDuration, Math.max(0, Math.ceil((endsAt - nowServer) / 1000)));
    });

    const lastWarnSecRef = useRef<number>(999);
    const expiredSentRef = useRef<boolean>(false);

    useEffect(() => {
      lastWarnSecRef.current = 999;
      expiredSentRef.current = false;

      const updateTick = () => {
        const nowServer = Date.now() + serverOffsetMs;
        const secs = Math.min(safeDuration, Math.max(0, Math.ceil((endsAt - nowServer) / 1000)));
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
    }, [endsAt, safeDuration, serverOffsetMs, onExpiredChange]);

    const minutes = Math.floor(remainingSec / 60);
    const seconds = remainingSec % 60;
    const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    const progressRatio = Math.max(0, Math.min(1, remainingSec / safeDuration));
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
        <span className="text-[11px] font-bold text-slate-500 leading-tight mt-0.5">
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
  registerInput: (categoryId: string, el: HTMLInputElement | null) => void;
  onChange: (categoryId: string, value: string) => void;
  onEnterKey: (index: number) => void;
  onFocus: (categoryId: string) => void;
  onBlur: () => void;
}

/**
 * Memoized category input card so typing in one field does not re-render sibling inputs on budget mobile CPUs.
 */
const CategoryInputCard: React.FC<CategoryInputCardProps> = React.memo(
  ({
    cat,
    index,
    letter,
    value,
    isLocked,
    isLast,
    registerInput,
    onChange,
    onEnterKey,
    onFocus,
    onBlur,
  }) => {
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
          ref={(el) => registerInput(cat.id, el)}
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
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEnterKey(index);
            }
          }}
          onFocus={() => onFocus(cat.id)}
          onBlur={onBlur}
          className="w-full min-h-[44px] sm:min-h-[48px] px-2.5 sm:px-4 rounded-xl border-2 border-slate-200 bg-white text-[#0F1D36] text-base font-bold placeholder:text-xs sm:placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
        />
      </div>
    );
  },
);

function pickDifferentLetter(prevLetter: string, avoidTarget?: string): string {
  for (let tries = 0; tries < 8; tries++) {
    const idx = getSecureRandomInt(PLAYABLE_ARABIC_LETTERS.length);
    const candidate = PLAYABLE_ARABIC_LETTERS[idx];
    if (candidate !== prevLetter && candidate !== avoidTarget) {
      return candidate;
    }
  }
  return PLAYABLE_ARABIC_LETTERS[0];
}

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

  // Synchronized 3-second interactive letter draw state
  const [drawPhase, setDrawPhase] = useState<'spinning' | 'revealed' | 'done'>(() => {
    if (!round) return 'done';
    const remainingMs = Math.max(
      0,
      Math.min(LETTER_DRAW_DURATION_MS, round.startedAt + LETTER_DRAW_DURATION_MS - (Date.now() + serverOffsetMs)),
    );
    return remainingMs > 250 ? 'spinning' : 'done';
  });
  const [drawLetter, setDrawLetter] = useState<string>(() =>
    round ? pickDifferentLetter('', round.letter) : 'أ',
  );
  const [drawStep, setDrawStep] = useState<number>(0);

  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [timerExpired, setTimerExpired] = useState(false);
  const { isKeyboardOpen } = useVisualViewportLock(drawPhase === 'done' && Boolean(round));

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
  const categoriesRef = useRef(room.settings.categories);
  categoriesRef.current = room.settings.categories;
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const focusScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const registerInput = useCallback((categoryId: string, el: HTMLInputElement | null) => {
    if (el) {
      inputRefs.current[categoryId] = el;
    } else {
      delete inputRefs.current[categoryId];
    }
  }, []);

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

  // Lightweight, low-CPU 3-second letter draw synced to round.startedAt
  useEffect(() => {
    if (!round || round.status !== 'playing') {
      setDrawPhase('done');
      return;
    }

    const remainingMs = Math.max(
      0,
      Math.min(
        LETTER_DRAW_DURATION_MS,
        round.startedAt + LETTER_DRAW_DURATION_MS - (Date.now() + serverOffsetMs),
      ),
    );

    if (remainingMs <= 250) {
      setDrawLetter(round.letter);
      setDrawPhase('done');
      return;
    }

    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setDrawLetter(round.letter);
      setDrawPhase('revealed');
      soundFx.playLetterReveal();
      timers.push(
        setTimeout(() => {
          setDrawPhase('done');
        }, Math.min(900, remainingMs)),
      );
      return () => {
        for (const t of timers) clearTimeout(t);
      };
    }

    const spinBudgetMs = Math.max(500, remainingMs - LETTER_REVEAL_HOLD_MS);
    setDrawPhase('spinning');
    setDrawStep(0);

    let lastPicked = pickDifferentLetter('', round.letter);
    setDrawLetter(lastPicked);

    // Quadratic decelerating schedule (~14 lightweight ticks — zero rAF loops or GPU thrashing)
    for (let i = 1; i <= DRAW_STEP_COUNT; i++) {
      const progress = i / (DRAW_STEP_COUNT + 1);
      const delayMs = Math.round(spinBudgetMs * progress * progress);
      const nextLetter = pickDifferentLetter(lastPicked, round.letter);
      lastPicked = nextLetter;
      timers.push(
        setTimeout(() => {
          setDrawLetter(nextLetter);
          setDrawStep(i);
          soundFx.playLetterSpinTick(i);
        }, delayMs),
      );
    }

    // Land on the official round letter with celebration chime
    timers.push(
      setTimeout(() => {
        setDrawLetter(round.letter);
        setDrawStep(DRAW_STEP_COUNT + 1);
        setDrawPhase('revealed');
        soundFx.playLetterReveal();
      }, spinBudgetMs),
    );

    // Unlock inputs cleanly right at 3.0s
    timers.push(
      setTimeout(() => {
        setDrawPhase('done');
      }, remainingMs),
    );

    return () => {
      for (const t of timers) clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey]);

  // Auto-focus first category input as soon as the 3-second draw completes
  useEffect(() => {
    if (drawPhase !== 'done' || !round || round.status !== 'playing' || timerExpired) return;
    const firstCat = categoriesRef.current[0];
    if (!firstCat) return;
    const timer = setTimeout(() => {
      const el = inputRefs.current[firstCat.id];
      if (el && !el.disabled) {
        el.focus({ preventScroll: true });
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [drawPhase, roundKey, round?.status, timerExpired]);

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

  const isLocked = !round || round.status !== 'playing' || timerExpired || drawPhase !== 'done';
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

  const scrollFieldIntoScroller = useCallback((categoryId: string, delayMs = 0) => {
    if (focusScrollTimerRef.current) {
      clearTimeout(focusScrollTimerRef.current);
      focusScrollTimerRef.current = null;
    }
    const performScroll = () => {
      const scroller = scrollerRef.current;
      const input = inputRefs.current[categoryId];
      if (!scroller || !input) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const card = input.closest('.ticket-surface') ?? input;
      const cardRect = card.getBoundingClientRect();
      const padding = 12;
      if (cardRect.bottom > scrollerRect.bottom - padding) {
        scroller.scrollTop += cardRect.bottom - (scrollerRect.bottom - padding);
      } else if (cardRect.top < scrollerRect.top + padding) {
        scroller.scrollTop -= scrollerRect.top + padding - cardRect.top;
      }
      if (window.scrollY !== 0) {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    };
    if (delayMs > 0) {
      focusScrollTimerRef.current = setTimeout(performScroll, delayMs);
    } else {
      window.requestAnimationFrame(performScroll);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (focusScrollTimerRef.current) {
        clearTimeout(focusScrollTimerRef.current);
      }
    };
  }, []);

  const handleFieldFocus = useCallback(
    (categoryId: string) => {
      // Let soft keyboard finish resizing before centering inside the inner scroller only
      scrollFieldIntoScroller(categoryId, 180);
    },
    [scrollFieldIntoScroller],
  );

  const handleEnterKey = useCallback(
    (index: number) => {
      if (isLockedRef.current) return;
      const cats = categoriesRef.current;
      const nextCat = cats[index + 1];
      if (nextCat) {
        const nextInput = inputRefs.current[nextCat.id];
        if (nextInput && !nextInput.disabled) {
          nextInput.focus({ preventScroll: true });
          scrollFieldIntoScroller(nextCat.id, 0);
          return;
        }
      }
      // On the last input, flush and dismiss mobile keyboard cleanly
      const currentCat = cats[index];
      if (currentCat) {
        inputRefs.current[currentCat.id]?.blur();
      }
      flushAllNow(false);
    },
    [flushAllNow, scrollFieldIntoScroller],
  );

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

  // Dedicated 3-Second Interactive Letter Draw Stage (prevents spoiling the letter before landing)
  if (drawPhase !== 'done') {
    const isRevealed = drawPhase === 'revealed';
    const progressPct = isRevealed
      ? 100
      : Math.min(92, Math.round(((drawStep + 1) / (DRAW_STEP_COUNT + 1)) * 100));

    return (
      <div
        data-testid="letter-draw-stage"
        className="mx-auto w-full max-w-2xl px-4 sm:px-6 py-10 sm:py-16 flex flex-col items-center justify-center animate-view-enter"
      >
        <section className="w-full ticket-surface rounded-3xl p-7 sm:p-10 text-center">
          <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-[#1D4ED8] mb-3">
            <Sparkles className="w-4 h-4 text-amber-500" aria-hidden="true" />
            <span>
              الجولة {round.roundNumber} من {room.settings.totalRounds} · قرعة الحرف
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0F1D36]">
            {isRevealed ? 'حرف الجولة جاهز — استعد!' : 'جارٍ سحب حرف الجولة...'}
          </h1>

          {/* Giant Tactile Letter Drum Plaque */}
          <div className="my-7 flex items-center justify-center">
            <div
              data-testid="letter-draw-tile"
              className={`w-32 h-32 sm:w-40 sm:h-40 rounded-3xl border-4 border-[#0F1D36] flex items-center justify-center select-none transition-transform duration-150 ${
                isRevealed
                  ? 'bg-amber-400 shadow-[0_8px_0_#0F1D36] scale-110'
                  : 'bg-[#EFF6FF] shadow-[0_5px_0_#0F1D36] scale-100'
              }`}
            >
              <span
                className={`font-display text-7xl sm:text-8xl font-black leading-none ${
                  isRevealed ? 'text-[#0F1D36]' : 'text-[#1D4ED8]'
                }`}
              >
                {drawLetter}
              </span>
            </div>
          </div>

          {/* Crisp Lightweight Progress Track */}
          <div className="mx-auto max-w-xs h-2.5 rounded-full bg-slate-200 overflow-hidden border border-slate-300/80">
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                isRevealed ? 'bg-emerald-500' : 'bg-[#1D4ED8]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <p className="mt-4 text-xs sm:text-sm font-bold text-slate-600">
            {isRevealed
              ? `ابدأ الكتابة الآن! لديك ${round.durationSec || 120} ثانية لملء ${totalCategories} تصنيفات.`
              : `ستبدأ الجولة فور توقف القرعة (مدة الجولة ${round.durationSec || 120} ثانية).`}
          </p>
        </section>
      </div>
    );
  }

  const buzzerButton = (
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
  );

  return (
    <div
      data-testid="play-viewport-shell"
      className="fixed inset-x-0 z-20 flex flex-col bg-canvas-grid"
      style={{
        top: 'calc(var(--vv-offset-top, 0px) + 56px)',
        height: 'calc(var(--vv-height, 100dvh) - 56px)',
      }}
    >
      {/* Non-scrolling Round Letter & Timer Card locked flush beneath the fixed header */}
      <div className="flex-none mx-auto w-full max-w-5xl px-3 sm:px-6 touch-none">
        <section
          data-testid="round-header-card"
          className="bg-white border-[1.5px] border-t-0 border-[#0F1D36]/14 shadow-[0_3px_0_rgba(15,29,54,0.08)] rounded-b-2xl sm:rounded-b-3xl px-3.5 py-2 sm:px-6 sm:py-2.5 flex items-center justify-between gap-3 sm:gap-4"
        >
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
              <p className="text-xs sm:text-sm font-bold text-slate-500 leading-tight">
                الجولة {round.roundNumber} من {room.settings.totalRounds}
              </p>
              <h1 className="font-display text-xl sm:text-2xl font-black text-[#0F1D36] leading-tight mt-0.5">
                حرف الجولة: {round.letter}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-tight mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5">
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
            durationSec={round.durationSec || 120}
            serverOffsetMs={serverOffsetMs}
            onExpiredChange={handleExpiredChange}
          />
        </section>
      </div>

      {/* Independent Scrollable Answers Area — header & round card NEVER move while typing/scrolling */}
      <div
        ref={scrollerRef}
        data-testid="play-answers-scroller"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
      >
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-6 pt-3.5 sm:pt-5 pb-6 animate-view-enter">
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
                  registerInput={registerInput}
                  onChange={handleFieldChange}
                  onEnterKey={handleEnterKey}
                  onFocus={handleFieldFocus}
                  onBlur={handleBlurFlush}
                />
              ))}
            </div>
          </section>

          {/* Desktop inline buzzer */}
          <div className="hidden sm:flex items-center justify-between gap-3 mt-6">
            <div className="text-sm text-slate-600">
              أول لاعب يضغط الزر يوقف الجولة فورًا ويقفل الإجابات عند الجميع.
            </div>
            {buzzerButton}
          </div>

          {/* Mobile inline buzzer while soft keyboard is open so typing keeps maximum space */}
          {isKeyboardOpen && <div className="sm:hidden mt-4">{buzzerButton}</div>}
        </div>
      </div>

      {/* Mobile Bottom Action Bar pinned when soft keyboard is closed */}
      {!isKeyboardOpen && (
        <div className="flex-none sm:hidden p-3 bg-white border-t border-slate-200 touch-none">
          {buzzerButton}
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, OctagonAlert, Save } from 'lucide-react';
import { doesAnswerStartWithLetter } from '../engine/arabic.ts';
import type { PublicRoomState } from '../engine/types.ts';
import { makeAnswerKey } from '../engine/voting.ts';
import { loadRoundDrafts, saveRoundDrafts } from '../services/sessionStorage.ts';
import { soundFx } from '../services/soundFx.ts';

interface PlayScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  onSyncAnswers: (answers: Record<string, string>) => void;
  onTriggerAutobus: (answers: Record<string, string>) => void;
}

export const PlayScreen: React.FC<PlayScreenProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  onSyncAnswers,
  onTriggerAutobus,
}) => {
  const round = room.currentRound;
  const roundKey = round ? `${room.code}_${round.roundNumber}` : '';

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

  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(() => {
    if (!round) return 200;
    const nowServer = Date.now() + serverOffsetMs;
    return Math.max(0, Math.ceil((round.endsAt - nowServer) / 1000));
  });

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWarnSecRef = useRef<number>(999);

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
    setAnswers(merged);
    setSubmitting(false);
    // Sync any recovered local drafts immediately to the server
    if (Object.values(merged).some((v) => v.trim().length > 0)) {
      onSyncAnswers(merged);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey]);

  // Synchronized server-authoritative countdown ticker
  useEffect(() => {
    if (!round) return;
    const updateTick = () => {
      const nowServer = Date.now() + serverOffsetMs;
      const secs = Math.max(0, Math.ceil((round.endsAt - nowServer) / 1000));
      setRemainingSec(secs);
      if (secs > 0 && secs <= 10 && secs < lastWarnSecRef.current) {
        lastWarnSecRef.current = secs;
        soundFx.playTickWarning();
      }
    };
    updateTick();
    const interval = setInterval(updateTick, 250);
    return () => clearInterval(interval);
  }, [round?.endsAt, serverOffsetMs, round]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, []);

  if (!round) return null;

  const isLocked = round.status !== 'playing' || remainingSec <= 0;

  const handleFieldChange = (categoryId: string, value: string) => {
    if (isLocked) return;
    const next = { ...answersRef.current, [categoryId]: value };
    setAnswers(next);
    saveRoundDrafts(room.code, round.roundNumber, next);

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      onSyncAnswers(answersRef.current);
      setLastSyncedAt(Date.now());
    }, 450);
  };

  const handleBlurFlush = () => {
    if (isLocked) return;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    onSyncAnswers(answersRef.current);
    setLastSyncedAt(Date.now());
  };

  const filledCount = useMemo(() => {
    return room.settings.categories.filter((c) => (answers[c.id] ?? '').trim().length > 0).length;
  }, [answers, room.settings.categories]);

  const totalCategories = room.settings.categories.length;
  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const progressRatio = Math.max(0, Math.min(1, remainingSec / round.durationSec));
  const isUrgent = remainingSec <= 30;

  const handleAutobusClick = () => {
    if (isLocked || submitting || filledCount === 0) return;
    setSubmitting(true);
    soundFx.playAutobusBuzzer();
    onTriggerAutobus(answersRef.current);
    // Reset submitting in case server rejects (e.g. empty error)
    setTimeout(() => setSubmitting(false), 1200);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 pt-4 pb-28 sm:pb-12 animate-view-enter">
      {/* Hero Round Letter & Server-Authoritative Timer Banner */}
      <section className="ticket-surface rounded-3xl p-4 sm:p-6 mb-5 flex items-center justify-between gap-4">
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
              {lastSyncedAt && (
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

        {/* Visual Circular Timer */}
        <div className="flex flex-col items-center shrink-0">
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
            <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle
                cx="44"
                cy="44"
                r="38"
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="7"
              />
              <circle
                cx="44"
                cy="44"
                r="38"
                fill="none"
                stroke={isUrgent ? '#DC2626' : '#1D4ED8'}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 38}
                strokeDashoffset={2 * Math.PI * 38 * (1 - progressRatio)}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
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
      </section>

      {/* Category Answer Cards Grid */}
      <section aria-label="حقول الإجابات">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {room.settings.categories.map((cat, idx) => {
            const val = answers[cat.id] ?? '';
            const trimmed = val.trim();
            const matchesLetter = trimmed.length > 0 && doesAnswerStartWithLetter(trimmed, round.letter);
            const mismatchLetter = trimmed.length > 0 && !matchesLetter;

            return (
              <div
                key={cat.id}
                className={`ticket-surface rounded-2xl p-4 transition-colors ${
                  matchesLetter
                    ? 'border-emerald-500/60 bg-emerald-50/20'
                    : mismatchLetter
                      ? 'border-amber-400 bg-amber-50/30'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label
                    htmlFor={`answer-input-${cat.id}`}
                    className="font-display text-base font-extrabold text-[#0F1D36] flex items-center gap-2"
                  >
                    <span className="font-mono-num text-xs font-bold text-slate-400">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>{cat.label}</span>
                  </label>
                  {matchesLetter && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      يبدأ بحرف {round.letter}
                    </span>
                  )}
                  {mismatchLetter && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      لا يبدأ بحرف {round.letter}
                    </span>
                  )}
                </div>

                <input
                  id={`answer-input-${cat.id}`}
                  type="text"
                  maxLength={60}
                  disabled={isLocked}
                  autoComplete="off"
                  placeholder={`اكتب ${cat.label} يبدأ بحرف ${round.letter}...`}
                  value={val}
                  onChange={(e) => handleFieldChange(cat.id, e.target.value)}
                  onBlur={handleBlurFlush}
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-white text-[#0F1D36] text-base font-bold placeholder:font-normal placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 transition-colors"
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Desktop Inline Buzzer & Mobile Sticky Bottom Action Bar (strictly compact <= 68px) */}
      <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-white/95 border-t border-slate-200 sm:static sm:bg-transparent sm:border-0 sm:p-0 sm:mt-6">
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

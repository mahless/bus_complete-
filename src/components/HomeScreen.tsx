import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Bus,
  Check,
  ChevronDown,
  Flag,
  KeyRound,
  Loader2,
  LogIn,
  Pencil,
  PlusCircle,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import type { AvatarId, PlayerProfile, SessionCredentials } from '../engine/types.ts';
import { useRegisterBackOverlay } from '../hooks/useMobileBackNavigation.ts';
import { AVATAR_OPTIONS, PlayerAvatar } from './Avatars.tsx';
import { CartoonBusIllustration } from './CartoonBusIllustration.tsx';

interface HomeScreenProps {
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
  initialRoomCode?: string;
  savedSession: SessionCredentials | null;
  onCreateRoom: (totalRounds: number) => Promise<void>;
  onJoinRoom: (roomCode: string) => Promise<void>;
  onResumeSession: () => Promise<void>;
  onDismissSession: () => void;
  loadingAction: 'create' | 'join' | 'resume' | null;
  errorMessage: string | null;
  errorNeedsRefresh?: boolean;
  errorNeedsSignIn?: boolean;
  onSignInAndContinue?: () => void;
  onClearError: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile,
  onProfileChange,
  initialRoomCode = '',
  savedSession,
  onCreateRoom,
  onJoinRoom,
  onResumeSession,
  onDismissSession,
  loadingAction,
  errorMessage,
  errorNeedsRefresh = false,
  errorNeedsSignIn = false,
  onSignInAndContinue,
  onClearError,
}) => {
  const [mode, setMode] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create');
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [totalRounds, setTotalRounds] = useState<number>(5);
  const [isNameConfirmed, setIsNameConfirmed] = useState<boolean>(() => profile.name.trim().length > 0);
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);
  const [isRoundsPickerOpen, setIsRoundsPickerOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const selectedAvatar = AVATAR_OPTIONS.find((opt) => opt.id === profile.avatarId) ?? AVATAR_OPTIONS[0];

  // Register collapsible pickers so mobile Back closes them before exiting
  useRegisterBackOverlay(isAvatarPickerOpen, () => setIsAvatarPickerOpen(false));
  useRegisterBackOverlay(isRoundsPickerOpen, () => setIsRoundsPickerOpen(false));

  const handleConfirmName = () => {
    const trimmed = profile.name.trim();
    if (!trimmed) return;
    if (trimmed !== profile.name) {
      onProfileChange({ ...profile, name: trimmed });
    }
    setIsNameConfirmed(true);
    nameInputRef.current?.blur();
    if (errorMessage) onClearError();
  };

  const handleEditName = () => {
    setIsNameConfirmed(false);
    window.requestAnimationFrame(() => {
      const el = nameInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingAction !== null) return;
    onClearError();
    if (profile.name.trim().length > 0) {
      setIsNameConfirmed(true);
    }
    if (mode === 'create') {
      await onCreateRoom(totalRounds);
    } else {
      await onJoinRoom(roomCode);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-3.5 sm:px-6 py-4 sm:py-8 animate-view-enter">
      {/* Reconnect Banner if saved session exists */}
      {savedSession && (
        <div className="mb-5 game-ticket rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1D4ED8] border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] text-white">
              <RotateCcw className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-display font-extrabold text-[#0F1D36] text-base leading-snug">
                عندك غرفة نشطة:{' '}
                <span className="font-mono-num tracking-wider text-[#1D4ED8] selectable-text">
                  {savedSession.roomCode}
                </span>
              </p>
              <p className="text-xs sm:text-sm font-medium text-[#263A5C]">
                ارجع الآن واستكمل اللعب بنفس نقاطك وإجاباتك.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onResumeSession()}
              disabled={loadingAction !== null}
              className="min-h-[44px] px-4 rounded-2xl game-btn game-btn-blue font-display font-extrabold text-sm whitespace-nowrap inline-flex items-center gap-2"
            >
              {loadingAction === 'resume' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{loadingAction === 'resume' ? 'جارٍ الرجوع...' : 'العودة للغرفة'}</span>
            </button>
            <button
              type="button"
              onClick={onDismissSession}
              disabled={loadingAction !== null}
              className="min-h-[44px] px-3.5 rounded-2xl game-btn game-btn-white text-sm font-extrabold text-[#0F1D36] whitespace-nowrap"
            >
              تجاهل
            </button>
          </div>
        </div>
      )}

      {/* Main Balanced Game Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-stretch">
        {/* Right Column (RTL Primary): Game Emblem + Entry Tabs + Player Controls + Main CTA */}
        <section className="lg:col-span-6 flex flex-col justify-between game-card rounded-3xl p-4 sm:p-7">
          <div>
            {/* Playful Game Logo Lockup (replaces plain repeated text title) */}
            <div className="flex flex-col items-center text-center">
              <div className="inline-flex items-center gap-2 rounded-2xl bg-[#1D4ED8] border-[3px] border-[#0F1D36] shadow-[0_5px_0_#0F1D36] px-4 py-2 sm:px-5 sm:py-2.5 -rotate-1">
                <span className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-[#FBBF24] border-2 border-[#0F1D36] text-[#0F1D36] shrink-0">
                  <Bus className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" aria-hidden="true" />
                </span>
                <h1 className="font-display text-2xl sm:text-[32px] font-extrabold text-white leading-[1.3] py-0.5 game-wordmark-shadow tracking-tight">
                  أوتوبيس <span className="text-[#FBBF24]">كومبليت</span>
                </h1>
              </div>
              <div className="mt-3 w-full max-w-[210px] h-2 rounded-full game-road-strip border border-[#0F1D36]" aria-hidden="true" />
            </div>

            {/* Clear Segmented Game Mode Tabs */}
            <div
              role="tablist"
              aria-label="اختيار الدخول للغرفة"
              className="mt-5 p-1.5 rounded-2xl bg-[#DBEAFE] border-[2.5px] border-[#0F1D36] grid grid-cols-2 gap-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'create'}
                onClick={() => {
                  setMode('create');
                  onClearError();
                }}
                className={`min-h-[46px] px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-display font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  mode === 'create'
                    ? 'bg-[#1D4ED8] text-white border-2 border-[#0F1D36] shadow-[0_3px_0_#0F1D36]'
                    : 'bg-transparent text-[#0F1D36] hover:bg-white/60 border-2 border-transparent'
                }`}
              >
                <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>إنشاء غرفة</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'join'}
                onClick={() => {
                  setMode('join');
                  setIsRoundsPickerOpen(false);
                  onClearError();
                }}
                className={`min-h-[46px] px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-display font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  mode === 'join'
                    ? 'bg-[#1D4ED8] text-white border-2 border-[#0F1D36] shadow-[0_3px_0_#0F1D36]'
                    : 'bg-transparent text-[#0F1D36] hover:bg-white/60 border-2 border-transparent'
                }`}
              >
                <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>الانضمام برمز</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {/* Game-Element Player Bar: Avatar Selector + Name Tag */}
              <div className="space-y-2.5 rounded-2xl bg-[#EFF6FF] border-2 border-[#0F1D36] p-3">
                <p className="text-xs font-extrabold text-[#163A9E]">بطاقة اللاعب</p>
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsRoundsPickerOpen(false);
                      setIsAvatarPickerOpen((prev) => !prev);
                    }}
                    aria-expanded={isAvatarPickerOpen}
                    aria-controls="avatar-picker-panel"
                    aria-label={`تغيير الصورة الرمزية (الحالية: ${selectedAvatar.label})`}
                    title="تغيير الشخصية"
                    className={`shrink-0 inline-flex items-center gap-1 h-[50px] ps-1.5 pe-2 rounded-2xl game-btn cursor-pointer ${
                      isAvatarPickerOpen ? 'bg-[#FEF3C7]' : 'bg-white'
                    }`}
                  >
                    <PlayerAvatar avatarId={profile.avatarId} size={36} />
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[#0F1D36] transition-transform duration-150 ${
                        isAvatarPickerOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {isNameConfirmed ? (
                    <button
                      type="button"
                      onClick={handleEditName}
                      aria-label={`تعديل اسم اللاعب: ${profile.name.trim()}`}
                      title="اضغط لتعديل الاسم"
                      className="inline-flex w-fit max-w-full min-w-0 min-h-[50px] px-4 py-1.5 rounded-2xl game-btn game-btn-blue font-display font-extrabold text-sm sm:text-base items-center justify-center gap-2"
                    >
                      <span className="truncate">{profile.name.trim()}</span>
                      <Pencil className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <input
                        ref={nameInputRef}
                        id="player-name-input"
                        type="text"
                        required
                        maxLength={24}
                        autoComplete="nickname"
                        aria-label="اسم اللاعب"
                        placeholder="اكتب اسمك..."
                        value={profile.name}
                        onChange={(e) => {
                          onProfileChange({ ...profile, name: e.target.value });
                          if (errorMessage) onClearError();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            handleConfirmName();
                          }
                        }}
                        className="flex-1 min-w-0 min-h-[50px] px-3.5 rounded-2xl border-[2.5px] border-[#0F1D36] bg-white text-sm sm:text-base font-bold text-[#0F1D36] placeholder:text-[#263A5C]/50 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/30"
                      />
                      <button
                        type="button"
                        onClick={handleConfirmName}
                        disabled={profile.name.trim().length === 0}
                        aria-label="تم"
                        title="تم"
                        className="shrink-0 inline-flex items-center justify-center w-[50px] h-[50px] rounded-2xl game-btn game-btn-amber"
                      >
                        <Check className="w-5 h-5 stroke-[3]" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {isAvatarPickerOpen && (
                  <div
                    id="avatar-picker-panel"
                    className="rounded-2xl border-2 border-[#0F1D36] bg-white p-2 grid grid-cols-3 sm:grid-cols-6 gap-1.5 animate-pop-in"
                  >
                    {AVATAR_OPTIONS.map((opt) => {
                      const selected = profile.avatarId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            onProfileChange({ ...profile, avatarId: opt.id as AvatarId });
                            setIsAvatarPickerOpen(false);
                          }}
                          aria-label={`اختيار صورة ${opt.label}`}
                          aria-pressed={selected}
                          className={`flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-xl border-2 transition-colors min-h-[64px] min-w-0 cursor-pointer ${
                            selected
                              ? 'border-[#0F1D36] bg-[#FEF3C7] shadow-[0_3px_0_#0F1D36]'
                              : 'border-[#DBEAFE] bg-[#EFF6FF]/60 hover:border-[#1D4ED8]'
                          }`}
                        >
                          <PlayerAvatar avatarId={opt.id} size={36} />
                          <span className="text-[11px] font-extrabold text-[#0F1D36] leading-tight whitespace-nowrap">
                            {opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Join Room Ticket Input */}
              {mode === 'join' && (
                <div className="rounded-2xl bg-[#FEF3C7] border-2 border-[#0F1D36] p-3.5">
                  <label htmlFor="room-code-input" className="block text-xs font-extrabold text-[#0F1D36] mb-1.5">
                    أدخل رمز التذكرة (الغرفة)
                  </label>
                  <input
                    id="room-code-input"
                    type="text"
                    required
                    maxLength={8}
                    dir="ltr"
                    placeholder="K7M4P2"
                    value={roomCode}
                    onChange={(e) => {
                      setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                      if (errorMessage) onClearError();
                    }}
                    className="w-full min-h-[54px] px-4 rounded-2xl border-[2.5px] border-[#0F1D36] bg-white text-center font-mono-num text-2xl font-extrabold tracking-[0.25em] text-[#1D4ED8] uppercase placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:text-[#263A5C]/45 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/30"
                  />
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className={`rounded-2xl px-4 py-3 text-sm font-extrabold flex flex-wrap items-center justify-between gap-2.5 border-[2.5px] ${
                    errorNeedsSignIn
                      ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#0F1D36]'
                      : 'bg-[#FEE2E2] border-[#DC2626] text-[#991B1B]'
                  }`}
                >
                  <span>{errorMessage}</span>
                  {errorNeedsSignIn && onSignInAndContinue ? (
                    <button
                      type="button"
                      onClick={onSignInAndContinue}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl game-btn game-btn-blue text-xs font-extrabold whitespace-nowrap shrink-0"
                    >
                      <LogIn className="w-3.5 h-3.5 text-[#FBBF24]" aria-hidden="true" />
                      <span>تسجيل الدخول والمتابعة</span>
                    </button>
                  ) : (
                    errorNeedsRefresh && (
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#DC2626] text-white border-2 border-[#0F1D36] text-xs font-extrabold whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>تحديث التطبيق</span>
                      </button>
                    )
                  )}
                </div>
              )}

              {/* Primary CTA Row */}
              {mode === 'create' ? (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-stretch gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAvatarPickerOpen(false);
                        setIsRoundsPickerOpen((prev) => !prev);
                      }}
                      aria-expanded={isRoundsPickerOpen}
                      aria-controls="rounds-picker-panel"
                      aria-label={`عدد الجولات (${totalRounds})`}
                      title="تغيير عدد الجولات"
                      className={`shrink-0 inline-flex items-center gap-1.5 min-h-[58px] px-3 rounded-2xl game-btn cursor-pointer ${
                        isRoundsPickerOpen ? 'bg-[#DBEAFE]' : 'bg-white'
                      }`}
                    >
                      <span className="inline-flex items-center justify-center min-w-[32px] h-[32px] px-1.5 rounded-xl bg-[#1D4ED8] border-2 border-[#0F1D36] font-mono-num font-extrabold text-sm text-white">
                        {totalRounds}
                      </span>
                      <span className="text-xs sm:text-sm font-display font-extrabold text-[#0F1D36] whitespace-nowrap">
                        {totalRounds === 1 ? 'جولة' : 'جولات'}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 text-[#0F1D36] transition-transform duration-150 ${
                          isRoundsPickerOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <button
                      type="submit"
                      data-start="true"
                      disabled={loadingAction !== null}
                      className="flex-1 min-w-0 min-h-[58px] px-4 sm:px-6 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-lg sm:text-xl flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      {loadingAction === 'create' ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
                          <span>جارٍ الإنشاء...</span>
                        </>
                      ) : (
                        <>
                          <span>إنشاء غرفة</span>
                          <ArrowLeft className="w-5 h-5 stroke-[2.8] shrink-0" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>

                  {isRoundsPickerOpen && (
                    <div
                      id="rounds-picker-panel"
                      className="rounded-2xl border-2 border-[#0F1D36] bg-[#EFF6FF] p-2 grid grid-cols-5 gap-1.5 sm:gap-2 animate-pop-in"
                    >
                      {[1, 3, 5, 7, 10].map((count) => {
                        const selected = totalRounds === count;
                        return (
                          <button
                            key={count}
                            type="button"
                            onClick={() => {
                              setTotalRounds(count);
                              setIsRoundsPickerOpen(false);
                            }}
                            aria-pressed={selected}
                            className={`min-h-[44px] rounded-xl font-mono-num font-extrabold text-base border-2 transition-colors cursor-pointer ${
                              selected
                                ? 'border-[#0F1D36] bg-[#FBBF24] text-[#0F1D36] shadow-[0_3px_0_#0F1D36]'
                                : 'border-[#0F1D36]/25 bg-white text-[#0F1D36] hover:border-[#1D4ED8]'
                            }`}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="submit"
                  data-start="true"
                  disabled={loadingAction !== null}
                  className="w-full min-h-[58px] px-6 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-lg sm:text-xl flex items-center justify-center gap-2.5"
                >
                  {loadingAction === 'join' ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
                      <span>جارٍ الدخول...</span>
                    </>
                  ) : (
                    <>
                      <span>دخول الغرفة الآن</span>
                      <ArrowLeft className="w-5 h-5 stroke-[2.8] shrink-0" aria-hidden="true" />
                    </>
                  )}
                </button>
              )}
            </form>
          </div>
        </section>

        {/* Left Column: Inline Cartoon Bus SVG Hero */}
        <aside className="lg:col-span-6 flex">
          <div className="w-full game-card rounded-3xl overflow-hidden flex flex-col">
            <div className="flex-1 flex items-end bg-[#DBEAFE]">
              <CartoonBusIllustration />
            </div>
            <div className="bg-[#0F1D36] px-5 pt-3 pb-4 text-white border-t-[3px] border-[#0F1D36]">
              <p className="font-display text-lg sm:text-xl font-extrabold leading-snug text-[#FBBF24]">
                قدامك 120 ثانية للكتابة او الاوتوبيس هيسيبك ويمشي 😄
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <span className="inline-flex items-center gap-1 rounded-xl bg-[#1D4ED8] border border-white/25 px-2.5 py-1 text-white">
                  فريدة: 10 نقاط
                </span>
                <span className="inline-flex items-center gap-1 rounded-xl bg-[#F59E0B] px-2.5 py-1 text-[#0F1D36]">
                  مكررة: 5 نقاط
                </span>
                <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 text-white">
                  مرفوضة/فارغة: 0
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Full-Width Horizontal Bus Stations Guide on Desktop / Vertical on Mobile */}
        <section className="lg:col-span-12 game-card rounded-3xl p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
              كيف تسير الجولة؟
            </h2>
            <span className="text-xs font-extrabold text-[#1D4ED8] bg-[#EFF6FF] border-2 border-[#0F1D36] rounded-xl px-2.5 py-0.5">
              3 محطات
            </span>
          </div>

          <div className="relative grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
            {/* Vertical Bus Route Line (Mobile) */}
            <span
              aria-hidden="true"
              className="lg:hidden pointer-events-none absolute right-[19px] top-6 bottom-6 w-[4px] bg-[#DBEAFE] border-x border-[#0F1D36]/20 rounded-full"
            />
            {/* Horizontal Bus Route Line (Desktop) */}
            <span
              aria-hidden="true"
              className="hidden lg:block pointer-events-none absolute right-10 left-10 top-[19px] h-[4px] bg-[#DBEAFE] border-y border-[#0F1D36]/20 rounded-full"
            />

            <div className="relative flex lg:flex-col items-start gap-3">
              <span className="relative z-10 w-10 h-10 rounded-xl bg-[#1D4ED8] border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] text-white font-mono-num font-extrabold text-sm flex items-center justify-center shrink-0">
                01
              </span>
              <div className="min-w-0 pt-0.5 lg:pt-0">
                <p className="font-display font-extrabold text-[#0F1D36] text-sm sm:text-base flex items-center gap-1.5">
                  <span>محطة الحرف والكتابة</span>
                  <Bus className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                </p>
                <p className="text-xs sm:text-sm font-medium text-[#263A5C] leading-relaxed mt-0.5">
                  قرعة سريعة لاختيار الحرف، وبعدها 120 ثانية لملء التصنيفات بأسرع ما عندك.
                </p>
              </div>
            </div>

            <div className="relative flex lg:flex-col items-start gap-3">
              <span className="relative z-10 w-10 h-10 rounded-xl bg-[#FBBF24] border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] text-[#0F1D36] font-mono-num font-extrabold text-sm flex items-center justify-center shrink-0">
                02
              </span>
              <div className="min-w-0 pt-0.5 lg:pt-0">
                <p className="font-display font-extrabold text-[#0F1D36] text-sm sm:text-base flex items-center gap-1.5">
                  <span>أوتوبيس كومبليت!</span>
                  <Flag className="w-4 h-4 text-[#D97706] shrink-0" aria-hidden="true" />
                </p>
                <p className="text-xs sm:text-sm font-medium text-[#263A5C] leading-relaxed mt-0.5">
                  أول لاعب يخلص إجاباته ويضغط الزر يوقف الأتوبيس ويقفل الكتابة عند الكل.
                </p>
              </div>
            </div>

            <div className="relative flex lg:flex-col items-start gap-3">
              <span className="relative z-10 w-10 h-10 rounded-xl bg-[#FFFFFF] border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] text-[#1D4ED8] font-mono-num font-extrabold text-sm flex items-center justify-center shrink-0">
                03
              </span>
              <div className="min-w-0 pt-0.5 lg:pt-0">
                <p className="font-display font-extrabold text-[#0F1D36] text-sm sm:text-base flex items-center gap-1.5">
                  <span>محطة التقييم والتتويج</span>
                  <Trophy className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
                </p>
                <p className="text-xs sm:text-sm font-medium text-[#263A5C] leading-relaxed mt-0.5">
                  المضيف يعتمد الإجابات وتُحسب النقاط تلقائيًا حتى منصة التتويج النهائية.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

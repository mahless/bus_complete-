import React, { useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, KeyRound, LogIn, PlusCircle, RotateCcw, Users } from 'lucide-react';
import type { AvatarId, PlayerProfile, SessionCredentials } from '../engine/types.ts';
import { AVATAR_OPTIONS, PlayerAvatar } from './Avatars.tsx';

const HERO_IMAGE_URL = '/src/assets/images/autobus_hero_illustration_1797455743399.jpg';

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
  const [imgFailed, setImgFailed] = useState(false);
  const [isNameConfirmed, setIsNameConfirmed] = useState<boolean>(() => profile.name.trim().length > 0);
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);
  const [isRoundsPickerOpen, setIsRoundsPickerOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const selectedAvatar = AVATAR_OPTIONS.find((opt) => opt.id === profile.avatarId) ?? AVATAR_OPTIONS[0];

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
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-10 animate-view-enter">
      {/* Reconnect Banner if saved session exists */}
      {savedSession && (
        <div className="mb-6 rounded-2xl bg-amber-50 border-2 border-[#0F1D36] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 border border-[#0F1D36] text-[#0F1D36]">
              <RotateCcw className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display font-bold text-[#0F1D36] text-base">
                لديك جلسة نشطة في الغرفة{' '}
                <span className="font-mono-num tracking-wider">{savedSession.roomCode}</span>
              </p>
              <p className="text-xs sm:text-sm text-slate-700">
                يمكنك العودة فورًا لاستكمال اللعب دون فقدان نقاطك أو إجاباتك.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onResumeSession()}
              disabled={loadingAction !== null}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1D4ED8] text-white font-bold text-sm whitespace-nowrap btn-tactile"
            >
              {loadingAction === 'resume' ? 'جارٍ الاستعادة...' : 'العودة للغرفة'}
            </button>
            <button
              type="button"
              onClick={onDismissSession}
              className="min-h-[44px] px-3 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-amber-100 whitespace-nowrap"
            >
              تجاهل
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Column Editorial Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Right Column (RTL Primary): Player Identity + Room Entry */}
        <section className="lg:col-span-6 flex flex-col justify-between ticket-surface rounded-3xl p-4 sm:p-8">
          <div>
            <h1 className="font-display text-[26px] sm:text-[32px] font-black text-[#0F1D36] text-center leading-tight [text-wrap:balance]">
              «أوتوبيس كومبليت»
            </h1>

            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="اختيار الدخول للغرفة"
              className="mt-6 grid grid-cols-2 gap-3"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'create'}
                onClick={() => {
                  setMode('create');
                  onClearError();
                }}
                className={`min-h-[46px] px-2 sm:px-3 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-all whitespace-nowrap cursor-pointer ${
                  mode === 'create'
                    ? 'bg-white text-[#1D4ED8] border border-[#1D4ED8]/45 shadow-[0_0_22px_rgba(37,99,235,0.35),0_4px_14px_rgba(29,78,216,0.2)]'
                    : 'bg-white text-slate-600 border border-slate-200 shadow-sm hover:text-[#0F1D36] hover:border-slate-300'
                }`}
              >
                <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>إنشاء غرفة جديدة</span>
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
                className={`min-h-[46px] px-2 sm:px-3 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-all whitespace-nowrap cursor-pointer ${
                  mode === 'join'
                    ? 'bg-white text-[#1D4ED8] border border-[#1D4ED8]/45 shadow-[0_0_22px_rgba(37,99,235,0.35),0_4px_14px_rgba(29,78,216,0.2)]'
                    : 'bg-white text-slate-600 border border-slate-200 shadow-sm hover:text-[#0F1D36] hover:border-slate-300'
                }`}
              >
                <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>الانضمام برمز</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              {/* Player Avatar (collapsible, image only) & Exact-Fit Name Button / Editor */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setIsAvatarPickerOpen((prev) => !prev)}
                    aria-expanded={isAvatarPickerOpen}
                    aria-controls="avatar-picker-panel"
                    aria-label={`تغيير الصورة الرمزية (الحالية: ${selectedAvatar.label})`}
                    title="تغيير الصورة الرمزية"
                    className={`shrink-0 inline-flex items-center gap-1 h-[46px] ps-1.5 pe-2 rounded-2xl border-2 bg-white transition-colors ${
                      isAvatarPickerOpen
                        ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/20'
                        : 'border-[#0F1D36]/15 hover:border-[#1D4ED8]/50'
                    }`}
                  >
                    <PlayerAvatar avatarId={profile.avatarId} size={34} />
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                        isAvatarPickerOpen ? 'rotate-180 text-[#1D4ED8]' : 'text-[#0F1D36]'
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
                      className="inline-flex w-fit max-w-full min-w-0 min-h-[46px] px-4 py-1.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold text-sm sm:text-base items-center justify-center btn-tactile"
                    >
                      <span className="truncate">{profile.name.trim()}</span>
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
                        className="flex-1 min-w-0 max-w-[200px] sm:max-w-[240px] min-h-[46px] px-3.5 rounded-xl border-2 border-[#1D4ED8] bg-white text-sm font-bold text-[#0F1D36] placeholder:text-slate-400 focus:outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={handleConfirmName}
                        disabled={profile.name.trim().length === 0}
                        aria-label="تم"
                        title="تم"
                        className="shrink-0 inline-flex items-center justify-center w-[46px] h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white transition-colors"
                      >
                        <Check className="w-5 h-5 stroke-[2.5]" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {isAvatarPickerOpen && (
                  <div
                    id="avatar-picker-panel"
                    className="rounded-2xl border border-slate-200 bg-slate-50/80 p-2 grid grid-cols-6 gap-1 sm:gap-1.5"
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
                          className={`flex flex-col items-center justify-center gap-0.5 px-0 sm:px-1.5 py-1 rounded-xl border-2 transition-all min-h-[58px] min-w-0 ${
                            selected
                              ? 'border-[#1D4ED8] bg-blue-50/70 ring-2 ring-[#1D4ED8]/20'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <PlayerAvatar avatarId={opt.id} size={38} />
                          <span className="text-[10px] font-bold text-slate-700 leading-[1.15] whitespace-nowrap">
                            {opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mode-Specific Field & Action */}
              {mode === 'join' && (
                <div>
                  <label htmlFor="room-code-input" className="block text-sm font-bold text-[#0F1D36] mb-1.5">
                    رمز الغرفة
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
                    className="w-full min-h-[52px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50/70 text-center font-mono-num text-xl font-bold tracking-[0.25em] text-[#0F1D36] uppercase placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:text-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:outline-none transition-colors"
                  />
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className={`rounded-xl px-4 py-3 text-sm font-bold flex flex-wrap items-center justify-between gap-2.5 border ${
                    errorNeedsSignIn
                      ? 'bg-blue-50 border-blue-300 text-[#0F1D36]'
                      : 'bg-red-50 border-red-300 text-red-800'
                  }`}
                >
                  <span>{errorMessage}</span>
                  {errorNeedsSignIn && onSignInAndContinue ? (
                    <button
                      type="button"
                      onClick={onSignInAndContinue}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#0F1D36] hover:bg-[#1E293B] text-white text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      <LogIn className="w-3.5 h-3.5 text-[#FBBF24]" aria-hidden="true" />
                      <span>تسجيل الدخول والمتابعة</span>
                    </button>
                  ) : (
                    errorNeedsRefresh && (
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>تحديث التطبيق</span>
                      </button>
                    )
                  )}
                </div>
              )}

              {mode === 'create' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setIsRoundsPickerOpen((prev) => !prev)}
                      aria-expanded={isRoundsPickerOpen}
                      aria-controls="rounds-picker-panel"
                      aria-label={`عدد الجولات (${totalRounds})`}
                      title="تغيير عدد الجولات"
                      className={`shrink-0 inline-flex items-center gap-1.5 h-[52px] px-3 rounded-2xl border-2 bg-white transition-colors cursor-pointer ${
                        isRoundsPickerOpen
                          ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/20'
                          : 'border-[#0F1D36]/15 hover:border-[#1D4ED8]/50'
                      }`}
                    >
                      <span className="inline-flex items-center justify-center min-w-[30px] h-[30px] px-1.5 rounded-xl bg-amber-400 border border-[#0F1D36] font-mono-num font-black text-sm text-[#0F1D36]">
                        {totalRounds}
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold text-[#0F1D36] whitespace-nowrap">
                        {totalRounds === 1 ? 'جولة' : 'جولات'}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                          isRoundsPickerOpen ? 'rotate-180 text-[#1D4ED8]' : 'text-[#0F1D36]'
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <button
                      type="submit"
                      data-start="true"
                      disabled={loadingAction !== null}
                      className="flex-1 min-w-0 min-h-[52px] px-4 sm:px-6 rounded-2xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-base sm:text-lg flex items-center justify-center gap-2 whitespace-nowrap btn-tactile"
                    >
                      <span>{loadingAction === 'create' ? 'جارٍ الإنشاء...' : 'إنشاء غرفة'}</span>
                      <ArrowLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
                    </button>
                  </div>

                  {isRoundsPickerOpen && (
                    <div
                      id="rounds-picker-panel"
                      className="rounded-2xl border border-slate-200 bg-slate-50/80 p-2 grid grid-cols-5 gap-1.5 sm:gap-2"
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
                            className={`min-h-[44px] rounded-xl font-mono-num font-bold text-sm border-2 transition-colors cursor-pointer ${
                              selected
                                ? 'border-[#0F1D36] bg-amber-400 text-[#0F1D36]'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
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
                  className="w-full min-h-[52px] px-6 rounded-2xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-base sm:text-lg flex items-center justify-center gap-2.5 btn-tactile"
                >
                  <span>{loadingAction === 'join' ? 'جارٍ الانضمام...' : 'دخول الغرفة الآن'}</span>
                  <ArrowLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>
        </section>

        {/* Left Column: Hero Illustration & Concise How-to-Play Strip */}
        <aside className="lg:col-span-6 flex flex-col gap-5">
          <div className="relative flex-1 min-h-[260px] lg:min-h-0 rounded-3xl overflow-hidden border-2 border-[#0F1D36] bg-[#DBEAFE]">
            {!imgFailed ? (
              <img
                src={HERO_IMAGE_URL}
                alt="رسم توضيحي لحافلة أوتوبيس كومبليت بألوان زرقاء وصفراء تعبر مدينة مشرقة"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover object-[12%_55%]"
              />
            ) : (
              <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center p-8 bg-gradient-to-br from-blue-100 to-amber-100 text-center">
                <Users className="w-12 h-12 text-[#1D4ED8] mb-3" />
                <p className="font-display text-2xl font-black text-[#0F1D36]">أوتوبيس كومبليت</p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F1D36]/95 via-[#0F1D36]/65 to-transparent pt-12 p-5 sm:p-6 text-white">
              <p className="font-display text-lg sm:text-xl font-extrabold leading-snug">
                قرعة حرف 4 ثوانٍ · 120 ثانية للكتابة · اعتماد المضيف
              </p>
              <p className="mt-1 text-xs sm:text-sm text-slate-200">
                10 نقاط للإجابة الفريدة · 5 نقاط للإجابة المكررة · 0 للمرفوضة أو الفارغة
              </p>
            </div>
          </div>

          {/* 3-Step Clean Editorial Guide */}
          <div className="ticket-surface rounded-3xl p-5 sm:p-6">
            <h2 className="font-display text-base font-extrabold text-[#0F1D36] mb-3">
              كيف تسير الجولة؟
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="font-display font-bold text-[#1D4ED8]">01. اكتب بسرعة</p>
                <p className="mt-1 text-slate-600 text-xs sm:text-sm leading-relaxed">
                  تبدأ قرعة سريعة لـ 4 ثوانٍ لاختيار حرف عربي موحّد، ثم عداد 120 ثانية لملء التصنيفات.
                </p>
              </div>
              <div>
                <p className="font-display font-bold text-[#D97706]">02. أوتوبيس كومبليت!</p>
                <p className="mt-1 text-slate-600 text-xs sm:text-sm leading-relaxed">
                  أول لاعب ينهي إجاباته ويضغط الزر يوقف الجولة فورًا ويقفل الإجابات عند الجميع.
                </p>
              </div>
              <div>
                <p className="font-display font-bold text-[#059669]">03. اعتماد المضيف والنقاط</p>
                <p className="mt-1 text-slate-600 text-xs sm:text-sm leading-relaxed">
                  يعتمد مضيف الغرفة الإجابات الصحيحة لكل لاعب، وتُجمع النقاط تلقائيًا في لوحة الترتيب.
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Edit3,
  LogOut,
  Play,
  Plus,
  Share2,
  Ticket,
  Trash2,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  addCustomCategory,
  MAX_CATEGORIES,
  MIN_CATEGORIES,
  removeCategory,
  updateCategoryLabel,
} from '../engine/categories.ts';
import type { Category, PublicRoomState } from '../engine/types.ts';
import { PlayerAvatar } from './Avatars.tsx';
import { HostClaimBanner } from './HostClaimBanner.tsx';

interface LobbyScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  onToggleReady: () => void;
  onUpdateSettings: (payload: { totalRounds?: number; categories?: Category[] }) => void;
  onStartRound: () => void;
  onClaimHost: () => void;
  onLeaveRoom: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  room,
  currentPlayerId,
  serverOffsetMs,
  onToggleReady,
  onUpdateSettings,
  onStartRound,
  onClaimHost,
  onLeaveRoom,
}) => {
  const me = room.players.find((p) => p.id === currentPlayerId);
  const isHost = room.hostId === currentPlayerId;

  const [copiedType, setCopiedType] = useState<'code' | 'share' | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');

  const copyText = async (text: string, type: 'code' | 'share') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 2000);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const inviteUrl = `${window.location.origin}/?room=${room.code}`;

  const handleShareInvite = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'أوتوبيس كومبليت',
          text: `انضم إلى غرفتي في لعبة أوتوبيس كومبليت! رمز الغرفة: ${room.code}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // User cancelled or share failed — fall back to copying the invite link
      }
    }
    await copyText(inviteUrl, 'share');
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    setCategoryError(null);
    const res = addCustomCategory(room.settings.categories, newCategoryName);
    if (!res.ok) {
      setCategoryError(res.error);
      return;
    }
    setNewCategoryName('');
    onUpdateSettings({ categories: res.categories });
  };

  const handleSaveEditCategory = (catId: string) => {
    setCategoryError(null);
    const res = updateCategoryLabel(room.settings.categories, catId, editingCatValue);
    if (!res.ok) {
      setCategoryError(res.error);
      return;
    }
    setEditingCatId(null);
    setEditingCatValue('');
    onUpdateSettings({ categories: res.categories });
  };

  const handleDeleteCategory = (catId: string) => {
    setCategoryError(null);
    const res = removeCategory(room.settings.categories, catId);
    if (!res.ok) {
      setCategoryError(res.error);
      return;
    }
    onUpdateSettings({ categories: res.categories });
  };

  const readyCount = room.players.filter((p) => p.isReady || p.isHost).length;

  return (
    <div className="mx-auto w-full max-w-6xl px-3.5 sm:px-6 py-4 sm:py-8 animate-view-enter">
      {/* Host Inactivity Recovery Banner for Non-Hosts */}
      <HostClaimBanner
        room={room}
        currentPlayerId={currentPlayerId}
        serverOffsetMs={serverOffsetMs}
        onClaimHost={onClaimHost}
      />

      {/* Perforated Bus Ticket Header with Room Code + Copy + Share Icon */}
      <section className="game-ticket rounded-3xl p-4 sm:p-6 mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-extrabold text-[#0F1D36] flex items-center gap-1.5">
            <Ticket className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
            <span>تذكرة الغرفة · شارك الرمز مع أصحابك</span>
          </p>

          <div className="mt-2.5 flex items-center gap-2 sm:gap-2.5">
            <span
              data-testid="room-code-display"
              dir="ltr"
              className="flex-1 min-w-0 sm:flex-none inline-flex items-center justify-center rounded-2xl bg-white border-[3px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] px-2.5 sm:px-4 py-1.5 font-mono-num text-2xl sm:text-4xl font-extrabold tracking-[0.14em] sm:tracking-[0.22em] text-[#1D4ED8] selectable-text"
            >
              {room.code}
            </span>

            <button
              type="button"
              onClick={() => void copyText(room.code, 'code')}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3 sm:px-3.5 rounded-xl game-btn game-btn-white text-xs sm:text-sm font-extrabold whitespace-nowrap"
            >
              {copiedType === 'code' ? (
                <>
                  <Check className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                  <span className="text-[#1D4ED8]">تم</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                  <span>نسخ</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleShareInvite()}
              aria-label={copiedType === 'share' ? 'تم نسخ رابط الدعوة' : 'مشاركة'}
              title={copiedType === 'share' ? 'تم نسخ رابط الدعوة' : 'مشاركة'}
              className="shrink-0 inline-flex items-center justify-center w-[46px] h-[46px] rounded-xl game-btn game-btn-blue"
            >
              {copiedType === 'share' ? (
                <Check className="w-5 h-5 text-[#FBBF24] stroke-[2.8]" aria-hidden="true" />
              ) : (
                <Share2 className="w-5 h-5 text-[#FBBF24]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className="pt-4 lg:pt-0 lg:ps-5 border-t-2 lg:border-t-0 lg:border-s-2 border-dashed border-[#0F1D36]/25 flex flex-wrap items-center gap-2.5 shrink-0">
          {!isHost && me && (
            <button
              type="button"
              onClick={onToggleReady}
              className={`min-h-[50px] px-5 rounded-2xl font-display font-extrabold text-sm sm:text-base flex items-center gap-2 whitespace-nowrap game-btn ${
                me.isReady
                  ? 'bg-[#DCFCE7] text-[#166534] hover:bg-[#BBF7D0]'
                  : 'game-btn-amber'
              }`}
            >
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              <span>{me.isReady ? 'مستعد — إلغاء' : 'أنا مستعد!'}</span>
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={onStartRound}
              className="min-h-[52px] px-6 rounded-2xl game-btn game-btn-blue font-display font-extrabold text-base sm:text-lg flex items-center gap-2 whitespace-nowrap"
            >
              <Play className="w-5 h-5 fill-[#FBBF24] text-[#FBBF24]" aria-hidden="true" />
              <span>ابدأ الرحلة الآن</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 min-h-[50px] px-4 rounded-2xl game-btn bg-white text-[#0F1D36] hover:bg-[#EFF6FF] text-sm font-extrabold whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 text-[#163A9E]" aria-hidden="true" />
            <span>مغادرة</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Players Cards Grid */}
        <section className="lg:col-span-5 game-card rounded-3xl p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2 pb-3.5 border-b-2 border-[#DBEAFE]">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36] flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#1D4ED8] border-2 border-[#0F1D36] text-white inline-flex items-center justify-center">
                <Users className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>الركاب ({room.players.length})</span>
            </h2>
            <span className="text-xs font-extrabold text-[#0F1D36] bg-[#FEF3C7] border-2 border-[#0F1D36] rounded-xl px-2.5 py-1 font-mono-num">
              جاهز {readyCount}/{room.players.length}
            </span>
          </div>

          <ul className="mt-4 space-y-2.5" data-testid="lobby-players-list">
            {room.players.map((p) => {
              const isMe = p.id === currentPlayerId;
              const isIdleHost =
                p.isHost &&
                !isMe &&
                Date.now() + serverOffsetMs - (p.lastSeenAt || 0) >= 65_000;
              const appearsOnline = p.isOnline && !isIdleHost;
              const isReady = p.isReady || p.isHost;

              return (
                <li
                  key={p.id}
                  className={`rounded-2xl border-2 border-[#0F1D36] p-3 flex items-center justify-between gap-3 ${
                    isMe
                      ? 'bg-[#EFF6FF] shadow-[0_3px_0_#1D4ED8]'
                      : 'bg-white shadow-[0_3px_0_rgba(15,29,54,0.12)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <PlayerAvatar avatarId={p.avatarId} size={46} />
                    <div className="min-w-0">
                      <p className="font-display font-extrabold text-sm sm:text-base text-[#0F1D36] truncate flex items-center gap-1.5 flex-wrap">
                        <span>{p.name}</span>
                        {isMe && (
                          <span className="text-[11px] font-extrabold text-[#1D4ED8]">(أنت)</span>
                        )}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold">
                        {p.isHost && (
                          <>
                            <span className="inline-flex items-center gap-1 text-[#D97706] whitespace-nowrap">
                              <Crown className="w-3.5 h-3.5 fill-[#FBBF24] shrink-0" aria-hidden="true" />
                              المضيف
                            </span>
                            <span aria-hidden="true" className="text-[#93C5FD]">·</span>
                          </>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap ${
                            appearsOnline ? 'text-[#1D4ED8]' : 'text-[#263A5C]/55'
                          }`}
                        >
                          {appearsOnline ? (
                            <>
                              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                              متصل
                            </>
                          ) : (
                            <>
                              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                              {p.isOnline ? 'غير نشط' : 'غير متصل'}
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {isReady ? (
                      <span className="inline-flex items-center gap-1 rounded-xl bg-[#DCFCE7] border-2 border-[#15803D] text-[#166534] px-2.5 py-1 text-xs font-extrabold">
                        <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                        مستعد
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-xl bg-[#EFF6FF] border-2 border-[#93C5FD] text-[#263A5C] px-2.5 py-1 text-xs font-extrabold">
                        ينتظر
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {room.players.length === 1 && (
            <div className="mt-4 pt-3.5 ticket-divider text-xs sm:text-sm font-medium text-[#263A5C] leading-relaxed">
              شارك تذكرة الغرفة <strong className="font-mono-num text-[#1D4ED8]">{room.code}</strong> مع
              أصدقائك أو اضغط <strong className="text-[#0F1D36]">ابدأ الرحلة الآن</strong> لتجربة سريعة.
            </div>
          )}
        </section>

        {/* Room Settings & Categories */}
        <section className="lg:col-span-7 game-card rounded-3xl p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b-2 border-[#DBEAFE]">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
              إعدادات الرحلة والتصنيفات
            </h2>
            <span className="text-xs font-extrabold text-[#0F1D36] bg-[#EFF6FF] border-2 border-[#0F1D36] rounded-xl px-2.5 py-1 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
              <span className="font-mono-num">{room.settings.roundDurationSec || 120}</span>
              <span>ثانية للجولة</span>
            </span>
          </div>

          {/* Rounds Count Cubes */}
          <div className="mt-5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-sm font-extrabold text-[#0F1D36]">عدد الجولات</span>
              {!isHost && (
                <span className="text-xs font-bold text-[#1D4ED8]">يحددها المضيف</span>
              )}
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[1, 3, 5, 7, 10].map((count) => {
                const active = room.settings.totalRounds === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ totalRounds: count })}
                    aria-pressed={active}
                    className={`min-h-[48px] rounded-2xl font-mono-num font-extrabold text-base border-[2.5px] transition-all ${
                      active
                        ? 'border-[#0F1D36] bg-[#FBBF24] text-[#0F1D36] shadow-[0_3px_0_#0F1D36]'
                        : 'border-[#0F1D36]/25 bg-white text-[#0F1D36] hover:border-[#1D4ED8] disabled:opacity-65'
                    }`}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Categories Manager */}
          <div className="mt-6 pt-5 ticket-divider">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-display text-base font-extrabold text-[#0F1D36]">
                التصنيفات ({room.settings.categories.length} / {MAX_CATEGORIES})
              </h3>
              <span className="text-xs font-bold text-[#263A5C]">
                فريدة: 10 · مكررة: 5
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {room.settings.categories.map((cat, idx) => {
                const isEditing = editingCatId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-[#EFF6FF] border-2 border-[#0F1D36] shadow-[0_2px_0_rgba(15,29,54,0.12)] min-h-[54px]"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 w-full">
                        <input
                          type="text"
                          value={editingCatValue}
                          maxLength={24}
                          aria-label={`تعديل اسم التصنيف ${cat.label}`}
                          onChange={(e) => setEditingCatValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveEditCategory(cat.id);
                            }
                            if (e.key === 'Escape') {
                              setEditingCatId(null);
                            }
                          }}
                          className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-xl border-2 border-[#1D4ED8] bg-white text-sm font-bold text-[#0F1D36] focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditCategory(cat.id)}
                          aria-label={`حفظ تعديل التصنيف ${cat.label}`}
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-[#15803D] border-2 border-[#0F1D36] text-white"
                        >
                          <Check className="w-4 h-4 stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCatId(null)}
                          aria-label="إلغاء التعديل"
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-white border-2 border-[#0F1D36] text-[#0F1D36]"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-[#1D4ED8] text-white font-mono-num text-xs font-extrabold flex items-center justify-center border border-[#0F1D36] shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-display font-extrabold text-sm sm:text-base text-[#0F1D36] truncate">
                            {cat.label}
                          </span>
                        </div>
                        {isHost && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(cat.id);
                                setEditingCatValue(cat.label);
                                setCategoryError(null);
                              }}
                              aria-label={`تعديل تصنيف ${cat.label}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl bg-white border-2 border-[#0F1D36]/20 text-[#1D4ED8] hover:border-[#0F1D36] transition-colors"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={room.settings.categories.length <= MIN_CATEGORIES}
                              onClick={() => handleDeleteCategory(cat.id)}
                              aria-label={`حذف تصنيف ${cat.label}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl bg-white border-2 border-[#0F1D36]/20 text-[#263A5C] hover:bg-[#DBEAFE] hover:text-[#0F1D36] hover:border-[#0F1D36] disabled:opacity-35 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {isHost && room.settings.categories.length < MAX_CATEGORIES && (
              <form onSubmit={handleAddCategory} className="mt-4 flex flex-col sm:flex-row gap-2">
                <label htmlFor="custom-category-input" className="sr-only">
                  إضافة تصنيف مخصص
                </label>
                <input
                  id="custom-category-input"
                  type="text"
                  maxLength={24}
                  placeholder="أضف تصنيفًا جديدًا (مثل: أكلة، مهنة، فيلم)..."
                  value={newCategoryName}
                  onChange={(e) => {
                    setNewCategoryName(e.target.value);
                    if (categoryError) setCategoryError(null);
                  }}
                  className="flex-1 min-h-[48px] px-4 rounded-2xl border-[2.5px] border-[#0F1D36] bg-white text-sm font-bold text-[#0F1D36] placeholder:text-[#263A5C]/50 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/30"
                />
                <button
                  type="submit"
                  className="min-h-[48px] px-5 rounded-2xl game-btn game-btn-navy font-display text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                  <span>إضافة تصنيف</span>
                </button>
              </form>
            )}

            {categoryError && (
              <p role="alert" className="mt-2 text-xs font-extrabold text-[#DC2626]">
                {categoryError}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

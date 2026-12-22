import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Edit3,
  Link2,
  LogOut,
  Play,
  Plus,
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
import { TrophyBadge } from './TrophyBadge.tsx';

interface LobbyScreenProps {
  room: PublicRoomState;
  currentPlayerId: string;
  serverOffsetMs: number;
  onToggleReady: () => void;
  onUpdateSettings: (payload: { totalRounds?: number; categories?: Category[] }) => void;
  onStartRound: () => void;
  onClaimHost: () => void;
  onLeaveRoom: () => void;
  onOpenPlayerTitles?: (playerId: string, playerName: string) => void;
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
  onOpenPlayerTitles,
}) => {
  const me = room.players.find((p) => p.id === currentPlayerId);
  const isHost = room.hostId === currentPlayerId;

  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 2000);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const inviteUrl = `${window.location.origin}/?room=${room.code}`;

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
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8 animate-view-enter">
      {/* Host Inactivity Recovery Banner for Non-Hosts */}
      <HostClaimBanner
        room={room}
        currentPlayerId={currentPlayerId}
        serverOffsetMs={serverOffsetMs}
        onClaimHost={onClaimHost}
      />

      {/* Room Invite Ticket Header */}
      <section className="ticket-surface rounded-3xl p-5 sm:p-6 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div>
          <p className="text-xs sm:text-sm font-bold text-slate-500">
            غرفة الانتظار · رمز الدعوة الخاص
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <span
              data-testid="room-code-display"
              dir="ltr"
              className="font-mono-num text-3xl sm:text-4xl font-bold tracking-[0.22em] text-[#1D4ED8]"
            >
              {room.code}
            </span>
            <button
              type="button"
              onClick={() => void copyText(room.code, 'code')}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs sm:text-sm font-bold text-[#0F1D36] transition-colors whitespace-nowrap"
            >
              {copiedType === 'code' ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  <span>تم نسخ الرمز</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>نسخ الرمز</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void copyText(inviteUrl, 'link')}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-xs sm:text-sm font-bold text-[#1D4ED8] transition-colors whitespace-nowrap"
            >
              {copiedType === 'link' ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  <span>تم نسخ رابط الدعوة</span>
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" aria-hidden="true" />
                  <span>نسخ رابط الدعوة</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isHost && me && (
            <button
              type="button"
              onClick={onToggleReady}
              className={`min-h-[46px] px-5 rounded-xl font-bold text-sm flex items-center gap-2 whitespace-nowrap btn-tactile ${
                me.isReady
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-amber-400 text-[#0F1D36] hover:bg-amber-300'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>{me.isReady ? 'أنت مستعد — إلغاء' : 'أنا مستعد للعب'}</span>
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={onStartRound}
              className="min-h-[48px] px-6 rounded-xl bg-[#1D4ED8] hover:bg-[#163A9E] text-white font-display font-extrabold text-sm sm:text-base flex items-center gap-2 whitespace-nowrap btn-tactile"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>ابدأ اللعبة الآن</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 min-h-[46px] px-4 rounded-xl bg-white border border-red-200 text-red-700 hover:bg-red-50 text-sm font-bold whitespace-nowrap transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>مغادرة</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Players List */}
        <section className="lg:col-span-5 ticket-surface rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36] flex items-center gap-2">
              <Users className="w-5 h-5 text-[#1D4ED8]" aria-hidden="true" />
              <span>اللاعبون ({room.players.length})</span>
            </h2>
            <span className="text-xs font-bold text-slate-500">
              المستعدون: {readyCount} / {room.players.length}
            </span>
          </div>

          <ul className="mt-4 divide-y divide-slate-100" data-testid="lobby-players-list">
            {room.players.map((p) => {
              const isMe = p.id === currentPlayerId;
              return (
                <li key={p.id} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <PlayerAvatar avatarId={p.avatarId} size={44} />
                    <div className="min-w-0">
                      <p className="font-bold text-sm sm:text-base text-[#0F1D36] truncate flex items-center gap-1.5 flex-wrap">
                        <span>{p.name}</span>
                        <TrophyBadge
                          badge={p.titleBadge}
                          playerName={p.name}
                          onClick={
                            onOpenPlayerTitles
                              ? () => onOpenPlayerTitles(p.id, p.name)
                              : undefined
                          }
                          showEquippedTitle
                          size="xs"
                        />
                        {isMe && <span className="text-xs font-bold text-[#1D4ED8]">(أنت)</span>}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        {p.isHost && (
                          <>
                            <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                              مضيف
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {(() => {
                          const isIdleHost =
                            p.isHost &&
                            !isMe &&
                            Date.now() + serverOffsetMs - (p.lastSeenAt || 0) >= 65_000;
                          const appearsOnline = p.isOnline && !isIdleHost;
                          return (
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                appearsOnline ? 'text-emerald-700' : 'text-slate-400'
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
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-xs font-bold">
                    {p.isReady || p.isHost ? (
                      <span className="text-emerald-700">مستعد</span>
                    ) : (
                      <span className="text-slate-400">في الانتظار</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {room.players.length === 1 && (
            <p className="mt-4 pt-4 ticket-divider text-xs sm:text-sm text-slate-600 leading-relaxed">
              شارك رمز الغرفة <strong className="font-mono-num text-[#0F1D36]">{room.code}</strong> مع
              أصدقائك للانضمام من هواتفهم، أو ابدأ فورًا لتجربة جولة سريعة.
            </p>
          )}
        </section>

        {/* Room Settings & Categories */}
        <section className="lg:col-span-7 ticket-surface rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-extrabold text-[#0F1D36]">
              إعدادات الجولة والتصنيفات
            </h2>
            <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
              مدة الجولة: <span className="font-mono-num text-[#0F1D36]">{room.settings.roundDurationSec || 120}</span> ثانية
            </span>
          </div>

          {/* Rounds Count Control */}
          <div className="mt-5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-sm font-bold text-[#0F1D36]">عدد الجولات</span>
              {!isHost && (
                <span className="text-xs text-slate-500">يتحكم المضيف في الإعدادات</span>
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
                    className={`min-h-[44px] rounded-xl font-mono-num font-bold text-sm border-2 transition-colors ${
                      active
                        ? 'border-[#0F1D36] bg-amber-400 text-[#0F1D36]'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 disabled:hover:border-slate-200'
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
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="font-display text-base font-extrabold text-[#0F1D36]">
                التصنيفات ({room.settings.categories.length} / {MAX_CATEGORIES})
              </h3>
              <span className="text-xs text-slate-500">
                فريدة: 10 نقاط · مكررة: 5 نقاط
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {room.settings.categories.map((cat, idx) => {
                const isEditing = editingCatId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 min-h-[52px]"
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
                          className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg border border-[#1D4ED8] bg-white text-sm font-bold text-[#0F1D36] focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditCategory(cat.id)}
                          aria-label={`حفظ تعديل التصنيف ${cat.label}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCatId(null)}
                          aria-label="إلغاء التعديل"
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono-num text-xs font-bold text-slate-400">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="font-bold text-sm text-[#0F1D36] truncate">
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
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-[#1D4ED8] hover:bg-white transition-colors"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={room.settings.categories.length <= MIN_CATEGORIES}
                              onClick={() => handleDeleteCategory(cat.id)}
                              aria-label={`حذف تصنيف ${cat.label}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-white disabled:opacity-35 transition-colors"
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
                  className="flex-1 min-h-[46px] px-4 rounded-xl border-2 border-slate-200 bg-white text-sm font-medium text-[#0F1D36] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[46px] px-5 rounded-xl bg-[#0F1D36] hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>إضافة تصنيف</span>
                </button>
              </form>
            )}

            {categoryError && (
              <p role="alert" className="mt-2 text-xs font-bold text-red-700">
                {categoryError}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  DoorOpen,
  History,
  IdCard,
  LayoutGrid,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { AvatarId, PlayerProfile, PublicRoomState, SessionCredentials } from '../engine/types.ts';
import type { ActiveRoomSummary } from '../services/firestoreRoomClient.ts';
import type { RoomActivityLogEntry, RoomActivityPhase } from '../services/roomActivityLog.ts';
import { AVATAR_OPTIONS, PlayerAvatar } from './Avatars.tsx';

type SettingsTab = 'rooms' | 'player';

interface ReturnControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTab;
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
  activeRoom: PublicRoomState | null;
  savedSession: SessionCredentials | null;
  isViewingRoom: boolean;
  isSignedIn: boolean;
  isAnonymous?: boolean;
  userDisplayName: string | null;
  userEmail: string | null;
  authBusy: boolean;
  activeRooms: ActiveRoomSummary[];
  roomsLoading: boolean;
  deletingRoomCode: string | null;
  onRefreshRooms: () => void;
  onReturnToActiveRoom: () => void;
  onLeaveCurrentRoom: () => void;
  onDeleteRoom: (room: ActiveRoomSummary) => void;
  onEnterRoom: (room: ActiveRoomSummary) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  isOwnerAdmin?: boolean;
  ownerUid?: string | null;
  activityLogs?: RoomActivityLogEntry[];
  activityLogsLoading?: boolean;
  deletingActivityCode?: string | null;
  clearingActivityLogs?: boolean;
  onRefreshActivityLogs?: () => void;
  onDeleteActivityLog?: (roomCode: string) => void;
  onClearActivityLogs?: () => void;
}

function getPhaseLabel(phase: RoomActivityPhase): string {
  switch (phase) {
    case 'lobby':
      return 'غرفة انتظار';
    case 'playing':
      return 'جولة جارية';
    case 'reviewing':
      return 'مرحلة التصويت';
    case 'results':
      return 'نتائج الجولة';
    case 'finished':
      return 'انتهت المباراة';
    case 'closed':
      return 'أُغلقت';
  }
}

function formatArabicDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export const ReturnControlModal: React.FC<ReturnControlModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'player',
  profile,
  onProfileChange,
  activeRoom,
  savedSession,
  isViewingRoom,
  isSignedIn,
  isAnonymous = false,
  userDisplayName,
  userEmail,
  authBusy,
  activeRooms,
  roomsLoading,
  deletingRoomCode,
  onRefreshRooms,
  onReturnToActiveRoom,
  onLeaveCurrentRoom,
  onDeleteRoom,
  onEnterRoom,
  onSignIn,
  onSignOut,
  isOwnerAdmin = false,
  ownerUid = null,
  activityLogs = [],
  activityLogsLoading = false,
  deletingActivityCode = null,
  clearingActivityLogs = false,
  onRefreshActivityLogs,
  onDeleteActivityLog,
  onClearActivityLogs,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [activityFilter, setActivityFilter] = useState<'all' | 'without_me'>('all');
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setNameSaved(false);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const selectedAvatar = AVATAR_OPTIONS.find((opt) => opt.id === profile.avatarId) ?? AVATAR_OPTIONS[0];

  const handleSaveName = () => {
    const trimmed = profile.name.trim();
    if (!trimmed) return;
    if (trimmed !== profile.name) {
      onProfileChange({ ...profile, name: trimmed });
    }
    setNameSaved(true);
    setTimeout(() => setNameSaved(false), 1800);
  };

  const withoutOwnerLogs = ownerUid
    ? activityLogs.filter((entry) => !entry.memberUids.includes(ownerUid))
    : activityLogs;
  const visibleActivityLogs =
    activityFilter === 'without_me' ? withoutOwnerLogs : activityLogs;

  const activeCode = activeRoom?.code ?? savedSession?.roomCode ?? null;

  const handleCopyCode = async () => {
    if (!activeCode) return;
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F1D36]/65 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white border-t-[3px] sm:border-[3px] border-[#0F1D36] shadow-[0_8px_0_#0F1D36] overflow-hidden animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b-[2.5px] border-[#0F1D36] bg-[#1D4ED8] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBBF24] border-2 border-[#0F1D36] shadow-[0_2px_0_#0F1D36] text-[#0F1D36]">
              <Settings className="w-5 h-5 stroke-[2.5]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="return-modal-title" className="font-display text-lg font-extrabold leading-[1.3]">
                إعدادات
              </h2>
              <p className="text-xs font-bold text-[#DBEAFE] truncate">
                بطاقة اللاعب والغرف
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl game-btn game-btn-white text-[#0F1D36] shrink-0"
          >
            <X className="w-5 h-5 stroke-[2.8]" />
          </button>
        </div>

        {/* Segmented Tabs: Rooms & Player Card */}
        <div className="px-4 pt-3 pb-2 bg-[#F5F7FA] border-b-2 border-[#DBEAFE]">
          <div
            role="tablist"
            aria-label="تبويبات الإعدادات"
            className="p-1 rounded-2xl bg-[#DBEAFE] border-[2.5px] border-[#0F1D36] grid grid-cols-2 gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'player'}
              onClick={() => setActiveTab('player')}
              className={`min-h-[42px] px-2.5 rounded-xl text-xs sm:text-sm font-display font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'player'
                  ? 'bg-[#1D4ED8] text-white border-2 border-[#0F1D36] shadow-[0_2px_0_#0F1D36]'
                  : 'bg-transparent text-[#0F1D36] hover:bg-white/60 border-2 border-transparent'
              }`}
            >
              <IdCard className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>بطاقة اللاعب</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rooms'}
              onClick={() => setActiveTab('rooms')}
              className={`min-h-[42px] px-2.5 rounded-xl text-xs sm:text-sm font-display font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'rooms'
                  ? 'bg-[#1D4ED8] text-white border-2 border-[#0F1D36] shadow-[0_2px_0_#0F1D36]'
                  : 'bg-transparent text-[#0F1D36] hover:bg-white/60 border-2 border-transparent'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>الغرف</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 pb-safe space-y-5 bg-[#F5F7FA]">
          {activeTab === 'player' ? (
            <div role="tabpanel" aria-label="بطاقة اللاعب" className="space-y-4">
              {/* Live Player Card Preview */}
              <div className="rounded-2xl border-[2.5px] border-[#0F1D36] bg-[#FEF3C7] shadow-[0_4px_0_#0F1D36] p-4 flex items-center gap-3.5">
                <div className="shrink-0 rounded-2xl bg-white border-2 border-[#0F1D36] p-1 shadow-[0_2px_0_#0F1D36]">
                  <PlayerAvatar avatarId={profile.avatarId} size={56} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold text-[#163A9E]">بطاقتك داخل اللعبة</p>
                  <p className="font-display text-lg font-extrabold text-[#0F1D36] truncate mt-0.5">
                    {profile.name.trim() || 'لاعب جديد'}
                  </p>
                  <p className="text-xs font-bold text-[#263A5C]">
                    الشخصية: {selectedAvatar.label}
                  </p>
                </div>
              </div>

              {/* Name Editor */}
              <div className="rounded-2xl border-2 border-[#0F1D36] bg-white p-4 space-y-2.5 shadow-[0_3px_0_rgba(15,29,54,0.12)]">
                <label
                  htmlFor="settings-player-name-input"
                  className="block text-xs font-extrabold text-[#163A9E]"
                >
                  اسم اللاعب
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="settings-player-name-input"
                    type="text"
                    maxLength={24}
                    autoComplete="nickname"
                    placeholder="اكتب اسمك..."
                    value={profile.name}
                    onChange={(e) => {
                      onProfileChange({ ...profile, name: e.target.value });
                      if (nameSaved) setNameSaved(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleSaveName();
                      }
                    }}
                    className="flex-1 min-w-0 min-h-[46px] px-3.5 rounded-xl border-[2.5px] border-[#0F1D36] bg-[#F5F7FA] text-sm sm:text-base font-bold text-[#0F1D36] placeholder:text-[#263A5C]/45 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/30"
                  />
                  <button
                    type="button"
                    onClick={handleSaveName}
                    disabled={profile.name.trim().length === 0}
                    className="shrink-0 min-h-[46px] px-4 rounded-xl game-btn game-btn-amber font-display font-extrabold text-sm inline-flex items-center gap-1.5"
                  >
                    {nameSaved ? (
                      <>
                        <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                        <span>تم</span>
                      </>
                    ) : (
                      <span>حفظ</span>
                    )}
                  </button>
                </div>
              </div>

              {/* Avatar Selector */}
              <div className="rounded-2xl border-2 border-[#0F1D36] bg-white p-4 space-y-2.5 shadow-[0_3px_0_rgba(15,29,54,0.12)]">
                <p className="text-xs font-extrabold text-[#163A9E]">اختر الشخصية</p>
                <div className="grid grid-cols-3 gap-2">
                  {AVATAR_OPTIONS.map((opt) => {
                    const selected = profile.avatarId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onProfileChange({ ...profile, avatarId: opt.id as AvatarId });
                        }}
                        aria-label={`اختيار صورة ${opt.label}`}
                        aria-pressed={selected}
                        className={`flex flex-col items-center justify-center gap-1.5 px-1.5 py-2.5 rounded-2xl border-2 transition-colors min-h-[76px] cursor-pointer ${
                          selected
                            ? 'border-[#0F1D36] bg-[#FEF3C7] shadow-[0_3px_0_#0F1D36]'
                            : 'border-[#DBEAFE] bg-[#EFF6FF]/60 hover:border-[#1D4ED8]'
                        }`}
                      >
                        <PlayerAvatar avatarId={opt.id} size={40} />
                        <span className="text-[11px] font-extrabold text-[#0F1D36] leading-tight whitespace-nowrap">
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-center text-xs font-bold text-[#263A5C]">
                تُحفظ التعديلات تلقائيًا وتظهر عند إنشاء غرفة أو الانضمام إليها.
              </p>
            </div>
          ) : (
            <div role="tabpanel" aria-label="الغرف" className="space-y-5">
          {/* Active Room Ticket Section */}
          <section aria-label="الغرفة النشطة">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-extrabold text-[#163A9E]">
                الغرفة النشطة
              </h3>
              {activeRoom && (
                <span className="text-xs font-extrabold text-[#0F1D36]">
                  {getPhaseLabel(activeRoom.phase)} · {activeRoom.players.length}{' '}
                  {activeRoom.players.length === 1 ? 'لاعب' : 'لاعبين'}
                </span>
              )}
            </div>

            {activeCode ? (
              <div className="rounded-2xl border-[2.5px] border-[#0F1D36] bg-[#FEF3C7] shadow-[0_3px_0_#0F1D36] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold text-[#0F1D36]">رمز الغرفة</p>
                    <p
                      data-testid="active-room-code"
                      className="font-mono-num text-2xl font-extrabold tracking-[0.18em] text-[#1D4ED8] mt-0.5 selectable-text"
                    >
                      {activeCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl game-btn game-btn-white text-xs font-extrabold"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-4 h-4 text-[#15803D]" />
                        <span className="text-[#166534]">تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 text-[#1D4ED8]" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {!isViewingRoom && (
                    <button
                      type="button"
                      onClick={onReturnToActiveRoom}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl game-btn game-btn-blue text-sm font-extrabold"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>العودة للغرفة</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onLeaveCurrentRoom}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl game-btn bg-white text-[#0F1D36] hover:bg-[#EFF6FF] text-sm font-extrabold ${
                      isViewingRoom ? 'sm:col-span-2' : ''
                    }`}
                  >
                    <DoorOpen className="w-4 h-4 shrink-0 text-[#163A9E]" />
                    <span>خروج من الغرفة</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border-2 border-dashed border-[#0F1D36]/30 bg-white px-4 py-4 text-center text-xs sm:text-sm font-bold text-[#263A5C]">
                لا توجد غرفة نشطة حاليًا. أنشئ غرفة جديدة أو انضم برمز.
              </div>
            )}
          </section>

          {/* Existing Active Rooms List */}
          <section aria-label="الغرف الموجودة">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-extrabold text-[#163A9E]">
                الغرف الموجودة ({activeRooms.length})
              </h3>
              <button
                type="button"
                onClick={onRefreshRooms}
                disabled={roomsLoading}
                className="inline-flex items-center gap-1 text-xs font-extrabold text-[#1D4ED8] hover:underline disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${roomsLoading ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>

            {roomsLoading && activeRooms.length === 0 ? (
              <div className="rounded-2xl border-2 border-[#0F1D36]/20 bg-white p-4 flex items-center justify-center gap-2 text-sm font-bold text-[#263A5C]">
                <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
                <span>جارٍ تحميل الغرف...</span>
              </div>
            ) : activeRooms.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#0F1D36]/25 bg-white p-4 text-center text-xs font-bold text-[#263A5C]">
                لا توجد غرف مفتوحة حاليًا.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {activeRooms.map((item) => {
                  const isCurrent = activeCode === item.code;
                  const isDeleting = deletingRoomCode === item.code;
                  return (
                    <li
                      key={`${item.transport}_${item.code}`}
                      className={`flex items-center justify-between gap-2.5 rounded-2xl border-2 border-[#0F1D36] p-3 ${
                        isCurrent
                          ? 'bg-[#DBEAFE] shadow-[0_3px_0_#1D4ED8]'
                          : 'bg-white shadow-[0_3px_0_rgba(15,29,54,0.12)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-num font-extrabold text-base text-[#0F1D36] tracking-wider">
                            {item.code}
                          </span>
                          {isCurrent && (
                            <span className="text-[11px] font-extrabold text-[#1D4ED8]">
                              · الحالية
                            </span>
                          )}
                          {item.isHost && (
                            <span className="text-[11px] font-extrabold text-[#92400E] bg-[#FEF3C7] border border-[#0F1D36]/30 rounded-lg px-1.5 py-0.5">
                              مضيف
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs font-bold text-[#263A5C]">
                          <span>{getPhaseLabel(item.phase)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-[#1D4ED8]" />
                            {item.playerCount} {item.playerCount === 1 ? 'لاعب' : 'لاعبين'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {(!isCurrent || !isViewingRoom) && (
                          <button
                            type="button"
                            onClick={() => onEnterRoom(item)}
                            disabled={isDeleting}
                            className="min-h-[38px] px-3.5 rounded-xl game-btn game-btn-blue text-xs font-extrabold"
                          >
                            دخول
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteRoom(item)}
                          disabled={isDeleting}
                          aria-label={
                            item.isHost
                              ? `حذف الغرفة ${item.code} وقطع الاتصال عن الجميع`
                              : `مغادرة الغرفة ${item.code}`
                          }
                          title={
                            item.isHost
                              ? 'حذف الغرفة وقطع الاتصال عن جميع اللاعبين تمامًا'
                              : 'مغادرة هذه الغرفة'
                          }
                          className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-xl border-2 border-[#0F1D36] bg-[#EFF6FF] hover:bg-[#0F1D36] text-[#0F1D36] hover:text-white transition-colors disabled:opacity-50"
                        >
                          {isDeleting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {activeRooms.some((r) => r.isHost) && (
              <p className="mt-2 text-[11px] font-bold text-[#263A5C] leading-relaxed">
                أيقونة الحذف بجوار غرفتك تغلقها نهائيًا وتخرج كل اللاعبين فورًا.
              </p>
            )}
          </section>

          {/* Owner-Only Persistent Room Activity Log */}
          {isOwnerAdmin && (
            <section aria-label="سجل الاستخدام" className="pt-4 ticket-divider space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <History className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                  <h3 className="text-xs font-extrabold text-[#0F1D36] truncate">
                    سجل الاستخدام ({activityLogs.length})
                  </h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onRefreshActivityLogs && (
                    <button
                      type="button"
                      onClick={onRefreshActivityLogs}
                      disabled={activityLogsLoading}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#1D4ED8] hover:underline disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${activityLogsLoading ? 'animate-spin' : ''}`} />
                      <span>تحديث</span>
                    </button>
                  )}
                  {activityLogs.length > 0 && onClearActivityLogs && !confirmClearLogs && (
                    <button
                      type="button"
                      onClick={() => setConfirmClearLogs(true)}
                      disabled={clearingActivityLogs}
                      className="text-xs font-extrabold text-[#DC2626] hover:underline disabled:opacity-50"
                    >
                      مسح الكل
                    </button>
                  )}
                </div>
              </div>

              {confirmClearLogs && onClearActivityLogs && (
                <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-[#DC2626] bg-[#FEE2E2] px-3 py-2 text-xs">
                  <span className="font-extrabold text-[#991B1B]">تأكيد مسح كل السجل؟</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmClearLogs(false)}
                      disabled={clearingActivityLogs}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[#0F1D36] font-extrabold text-[#0F1D36]"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClearLogs(false);
                        onClearActivityLogs();
                      }}
                      disabled={clearingActivityLogs}
                      className="px-2.5 py-1 rounded-lg bg-[#DC2626] text-white font-extrabold disabled:opacity-50"
                    >
                      {clearingActivityLogs ? 'جارٍ المسح...' : 'مسح'}
                    </button>
                  </div>
                </div>
              )}

              {activityLogs.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActivityFilter('all')}
                    aria-pressed={activityFilter === 'all'}
                    className={`px-3 py-1 rounded-xl text-xs font-extrabold border-2 transition-colors ${
                      activityFilter === 'all'
                        ? 'bg-[#0F1D36] text-white border-[#0F1D36]'
                        : 'bg-white text-[#0F1D36] border-[#0F1D36]/25'
                    }`}
                  >
                    الكل ({activityLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityFilter('without_me')}
                    aria-pressed={activityFilter === 'without_me'}
                    className={`px-3 py-1 rounded-xl text-xs font-extrabold border-2 transition-colors ${
                      activityFilter === 'without_me'
                        ? 'bg-[#FBBF24] text-[#0F1D36] border-[#0F1D36]'
                        : 'bg-white text-[#0F1D36] border-[#0F1D36]/25'
                    }`}
                  >
                    بدونك ({withoutOwnerLogs.length})
                  </button>
                </div>
              )}

              {activityLogsLoading && activityLogs.length === 0 ? (
                <div className="rounded-2xl border-2 border-[#0F1D36]/20 bg-white p-4 flex items-center justify-center gap-2 text-xs font-bold text-[#263A5C]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
                  <span>جارٍ تحميل السجل...</span>
                </div>
              ) : visibleActivityLogs.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-[#0F1D36]/25 bg-white p-3.5 text-center text-xs font-bold text-[#263A5C]">
                  {activityFilter === 'without_me'
                    ? 'لا توجد غرف استُخدمت بدونك حتى الآن.'
                    : 'لا توجد غرف مسجّلة في السجل حتى الآن.'}
                </div>
              ) : (
                <ul className="space-y-2 max-h-60 overflow-y-auto pl-0.5">
                  {visibleActivityLogs.map((entry) => {
                    const playedWithoutOwner = ownerUid
                      ? !entry.memberUids.includes(ownerUid)
                      : false;
                    const isDeleting = deletingActivityCode === entry.roomCode;
                    return (
                      <li
                        key={entry.roomCode}
                        className={`rounded-2xl border-2 p-3 space-y-1 ${
                          playedWithoutOwner
                            ? 'border-[#D97706] bg-[#FEF3C7]'
                            : 'border-[#0F1D36]/20 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
                              <span className="font-mono-num text-sm font-extrabold tracking-wider text-[#0F1D36]">
                                {entry.roomCode}
                              </span>
                              <span className="text-[11px] font-bold text-[#263A5C]">
                                {getPhaseLabel(entry.phase)}
                                {entry.roundsPlayed > 0 ? ` · ${entry.roundsPlayed} جولة` : ''}
                              </span>
                              {playedWithoutOwner && (
                                <span className="text-[10px] font-extrabold text-[#0F1D36] bg-[#FBBF24] border border-[#0F1D36]/40 px-1.5 py-0.5 rounded-md">
                                  بدونك
                                </span>
                              )}
                            </div>
                          </div>
                          {onDeleteActivityLog && (
                            <button
                              type="button"
                              onClick={() => onDeleteActivityLog(entry.roomCode)}
                              disabled={isDeleting || clearingActivityLogs}
                              aria-label={`حذف سجل الغرفة ${entry.roomCode}`}
                              className="inline-flex items-center justify-center min-h-[30px] min-w-[30px] rounded-lg text-[#263A5C] hover:text-[#DC2626] hover:bg-[#FEE2E2] transition-colors disabled:opacity-50"
                            >
                              {isDeleting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-[#0F1D36]">
                          <span className="font-extrabold">المضيف:</span>{' '}
                          <span className="font-bold">{entry.hostName}</span>
                        </p>
                        <p className="text-xs text-[#263A5C] leading-relaxed">
                          <span className="font-extrabold text-[#0F1D36]">اللاعبون:</span>{' '}
                          {entry.playerNames.length > 0
                            ? entry.playerNames.join('، ')
                            : entry.hostName}
                        </p>
                        <p className="flex items-center gap-1 text-[11px] font-bold text-[#263A5C]/80">
                          <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>{formatArabicDateTime(entry.updatedAtMs)}</span>
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="text-[11px] font-bold text-[#263A5C] leading-relaxed">
                هذا السجل مرئي لحسابك فقط.
              </p>
            </section>
          )}

          {/* Account & Sign Out Section */}
          <section aria-label="الحساب" className="pt-4 ticket-divider">
            {isSignedIn ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#0F1D36] truncate">
                      {isAnonymous ? 'دخول سريع (ضيف)' : userDisplayName || 'حسابك المسجّل'}
                    </p>
                    {isAnonymous ? (
                      <p className="text-xs font-medium text-[#263A5C]">
                        يمكنك اللعب مباشرة أو ربط حساب Google لمزامنة ملفك.
                      </p>
                    ) : (
                      userEmail && (
                        <p className="text-xs font-bold text-[#263A5C] truncate" dir="ltr">
                          {userEmail}
                        </p>
                      )
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    disabled={authBusy}
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border-2 border-[#DC2626] bg-[#FEE2E2] hover:bg-[#DC2626] text-[#991B1B] hover:text-white text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>خروج</span>
                  </button>
                </div>
                {isAnonymous && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={authBusy}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl game-btn game-btn-white text-xs sm:text-sm font-extrabold text-[#1D4ED8]"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>تسجيل الدخول بحساب Google</span>
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-2xl game-btn game-btn-blue text-sm font-extrabold"
              >
                <LogIn className="w-4 h-4 text-[#FBBF24]" />
                <span>تسجيل الدخول بحساب Google</span>
              </button>
            )}
          </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

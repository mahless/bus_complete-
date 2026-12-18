import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  DoorOpen,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { PublicRoomState, SessionCredentials } from '../engine/types.ts';
import type { ActiveRoomSummary } from '../services/firestoreRoomClient.ts';

interface ReturnControlModalProps {
  isOpen: boolean;
  onClose: () => void;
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
}

function getPhaseLabel(phase: PublicRoomState['phase']): string {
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
  }
}

export const ReturnControlModal: React.FC<ReturnControlModalProps> = ({
  isOpen,
  onClose,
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
}) => {
  const [copiedCode, setCopiedCode] = useState(false);

  if (!isOpen) return null;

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F1D36]/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border-t-2 sm:border-2 border-[#0F1D36] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-[#F8FAFC]">
          <div>
            <h2 id="return-modal-title" className="font-display text-lg font-extrabold text-[#0F1D36]">
              عودة وإدارة الغرف
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              تحكم بغرفتك النشطة والغرف المفتوحة وحسابك بسهولة
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-[#0F1D36] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Active Room Section */}
          <section aria-label="الغرفة النشطة">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-extrabold text-slate-500 tracking-wide">
                الغرفة النشطة
              </h3>
              {activeRoom && (
                <span className="text-xs font-bold text-[#1D4ED8]">
                  {getPhaseLabel(activeRoom.phase)} · {activeRoom.players.length}{' '}
                  {activeRoom.players.length === 1 ? 'لاعب' : 'لاعبين'}
                </span>
              )}
            </div>

            {activeCode ? (
              <div className="rounded-2xl border-2 border-[#1D4ED8]/25 bg-[#EFF6FF] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-600">رمز الغرفة النشطة</p>
                    <p
                      data-testid="active-room-code"
                      className="font-mono-num text-2xl font-black tracking-[0.18em] text-[#0F1D36] mt-0.5"
                    >
                      {activeCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white border border-[#1D4ED8]/25 text-[#1D4ED8] hover:bg-blue-50 text-xs font-extrabold transition-colors"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" />
                        <span className="text-emerald-700">تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>نسخ الرمز</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {!isViewingRoom && (
                    <button
                      type="button"
                      onClick={onReturnToActiveRoom}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-extrabold btn-tactile"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>العودة للغرفة</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onLeaveCurrentRoom}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-amber-500/40 bg-amber-50 hover:bg-amber-100 text-amber-950 text-sm font-extrabold transition-colors ${
                      isViewingRoom ? 'sm:col-span-2' : ''
                    }`}
                  >
                    <DoorOpen className="w-4 h-4 shrink-0" />
                    <span>خروج من الغرفة</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  «خروج من الغرفة» يعيدك فورًا للصفحة الرئيسية لتتمكن من إنشاء غرفة جديدة أو الانضمام لغيرها.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-600">
                لا توجد غرفة نشطة حاليًا. يمكنك إنشاء غرفة جديدة أو الانضمام برمز من الصفحة الرئيسية.
              </div>
            )}
          </section>

          {/* Existing Active Rooms List with Delete (Disconnect All) */}
          <section aria-label="الغرف الموجودة">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-extrabold text-slate-500 tracking-wide">
                الغرف الموجودة ({activeRooms.length})
              </h3>
              <button
                type="button"
                onClick={onRefreshRooms}
                disabled={roomsLoading}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#1D4ED8] hover:underline disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${roomsLoading ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>

            {roomsLoading && activeRooms.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
                <span>جاري تحميل الغرف الموجودة...</span>
              </div>
            ) : activeRooms.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                لا توجد غرف مفتوحة حاليًا.
              </div>
            ) : (
              <ul className="space-y-2">
                {activeRooms.map((item) => {
                  const isCurrent = activeCode === item.code;
                  const isDeleting = deletingRoomCode === item.code;
                  return (
                    <li
                      key={`${item.transport}_${item.code}`}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border p-3 transition-colors ${
                        isCurrent
                          ? 'border-[#1D4ED8]/40 bg-[#EFF6FF]/60'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num font-black text-base text-[#0F1D36] tracking-wider">
                            {item.code}
                          </span>
                          {isCurrent && (
                            <span className="text-[11px] font-extrabold text-[#1D4ED8]">
                              · الحالية
                            </span>
                          )}
                          {item.isHost && (
                            <span className="text-[11px] font-bold text-amber-700">
                              (مضيف)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                          <span>{getPhaseLabel(item.phase)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" />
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
                            className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D36] text-xs font-extrabold transition-colors disabled:opacity-50"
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
                          className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-600 text-red-600 hover:text-white transition-colors disabled:opacity-50"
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
              <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
                الضغط على أيقونة الحذف بجوار أي غرفة تديرها يحذفها نهائيًا ويقطع الاتصال عن جميع اللاعبين فيها فورًا.
              </p>
            )}
          </section>

          {/* Account & Sign Out Section */}
          <section aria-label="الحساب" className="pt-3 border-t border-slate-200">
            {isSignedIn ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#0F1D36] truncate">
                      {isAnonymous ? 'دخول سريع (ضيف)' : userDisplayName || 'حسابك المسجّل'}
                    </p>
                    {isAnonymous ? (
                      <p className="text-xs text-slate-500">
                        يمكنك اللعب مباشرة أو تسجيل الدخول بحساب Google لحفظ سجلك السحابي.
                      </p>
                    ) : (
                      userEmail && (
                        <p className="text-xs text-slate-500 truncate" dir="ltr">
                          {userEmail}
                        </p>
                      )
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    disabled={authBusy}
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>تسجيل خروج</span>
                  </button>
                </div>
                {isAnonymous && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={authBusy}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl border border-[#1D4ED8]/30 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-extrabold transition-colors disabled:opacity-60"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>تسجيل الدخول بحساب Google لحفظ السجل</span>
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#1D4ED8]/30 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-sm font-extrabold transition-colors disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                <span>تسجيل الدخول بحساب Google</span>
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

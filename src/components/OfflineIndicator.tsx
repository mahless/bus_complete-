import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../pwa/useOnlineStatus.ts';
import type { ConnectionState } from '../services/realtimeClient.ts';

export const OfflineIndicator: React.FC<{
  wsState?: ConnectionState;
  inRoom?: boolean;
}> = ({ wsState, inRoom }) => {
  const isOnline = useOnlineStatus();
  const [showReconnected, setShowReconnected] = useState(false);
  const wasDisconnectedRef = useRef(false);

  const isDisconnected = !isOnline || (Boolean(inRoom) && wsState === 'reconnecting');

  useEffect(() => {
    if (isDisconnected) {
      wasDisconnectedRef.current = true;
      setShowReconnected(false);
      return;
    }

    if (wasDisconnectedRef.current) {
      wasDisconnectedRef.current = false;
      setShowReconnected(true);
      const timer = window.setTimeout(() => {
        setShowReconnected(false);
      }, 3200);
      return () => window.clearTimeout(timer);
    }
  }, [isDisconnected]);

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed right-3 left-3 sm:left-auto sm:right-4 bottom-[max(1rem,var(--safe-bottom))] z-[90] flex items-center justify-center sm:justify-start gap-2 rounded-2xl bg-[#0F1D36] text-[#FBBF24] border-[2.5px] border-[#FBBF24] px-4 py-3 text-xs sm:text-sm font-extrabold shadow-[0_4px_0_rgba(15,29,54,0.35)] animate-pop-in"
      >
        <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>انقطع الاتصال — إجاباتك محفوظة على جهازك</span>
      </div>
    );
  }

  if (inRoom && wsState === 'reconnecting') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed right-3 left-3 sm:left-auto sm:right-4 bottom-[max(1rem,var(--safe-bottom))] z-[90] flex items-center justify-center sm:justify-start gap-2 rounded-2xl bg-[#F59E0B] text-[#0F1D36] border-[2.5px] border-[#0F1D36] px-4 py-3 text-xs sm:text-sm font-extrabold shadow-[0_4px_0_#0F1D36] animate-pop-in"
      >
        <RefreshCw className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
        <span>جارٍ إعادة الاتصال بالغرفة...</span>
      </div>
    );
  }

  if (showReconnected) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed right-3 left-3 sm:left-auto sm:right-4 bottom-[max(1rem,var(--safe-bottom))] z-[90] flex items-center justify-center sm:justify-start gap-2 rounded-2xl bg-[#1D4ED8] text-white border-[2.5px] border-[#0F1D36] px-4 py-3 text-xs sm:text-sm font-extrabold shadow-[0_4px_0_#0F1D36] animate-pop-in"
      >
        <Wifi className="w-4 h-4 text-[#FBBF24] shrink-0" aria-hidden="true" />
        <span>{inRoom ? 'عاد الاتصال — تم استرجاع الغرفة وإجاباتك' : 'عاد الاتصال بالإنترنت'}</span>
      </div>
    );
  }

  return null;
};

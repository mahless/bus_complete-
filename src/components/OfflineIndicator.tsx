import React from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../pwa/useOnlineStatus.ts';
import type { ConnectionState } from '../services/realtimeClient.ts';

export const OfflineIndicator: React.FC<{
  wsState?: ConnectionState;
  inRoom?: boolean;
}> = ({ wsState, inRoom }) => {
  const isOnline = useOnlineStatus();

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[90] flex items-center gap-2 rounded-xl bg-[#0F1D36] text-amber-300 border border-amber-400/40 px-4 py-2.5 text-xs sm:text-sm font-bold shadow-lg"
      >
        <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>أنت غير متصل بالإنترنت — تم حفظ إجاباتك محليًا</span>
      </div>
    );
  }

  if (inRoom && wsState === 'reconnecting') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[90] flex items-center gap-2 rounded-xl bg-amber-500 text-[#0F1D36] border border-[#0F1D36] px-4 py-2.5 text-xs sm:text-sm font-bold shadow-lg"
      >
        <RefreshCw className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
        <span>جارٍ إعادة الاتصال بالغرفة...</span>
      </div>
    );
  }

  return null;
};

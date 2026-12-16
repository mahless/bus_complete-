import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { useRegisterBackOverlay } from '../hooks/useMobileBackNavigation.ts';
import { usePWAInstall } from '../pwa/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useRegisterBackOverlay(showIOSGuide, () => setShowIOSGuide(false));

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="تثبيت التطبيق"
        title="تثبيت التطبيق"
        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] sm:min-h-[40px] px-2 md:px-3.5 py-2 rounded-xl bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 btn-tactile"
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="hidden md:inline">تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="تثبيت التطبيق على iOS"
          title="تثبيت على iOS"
          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] sm:min-h-[40px] px-2 md:px-3 py-2 rounded-xl bg-white text-[#0F1D36] text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 border border-[#0F1D36]/20 hover:bg-slate-50 transition-colors"
        >
          <Share className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">تثبيت على iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D36]/55 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 border-2 border-[#0F1D36] shadow-xl">
              <div className="flex items-center justify-between gap-4">
                <h3 id="ios-install-title" className="font-display text-lg font-extrabold text-[#0F1D36]">
                  تثبيت اللعبة على آيفون
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="إغلاق نافذة التثبيت"
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 leading-relaxed list-decimal list-inside">
                <li>اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari بالأسفل.</li>
                <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
                <li>اضغط <strong>إضافة</strong> لفتح «أوتوبيس كومبليت» كتطبيق مستقل.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#1D4ED8] text-white font-bold text-sm btn-tactile"
              >
                فهمت
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

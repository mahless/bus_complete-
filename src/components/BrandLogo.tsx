import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  onDark?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false, onDark = true }) => {
  return (
    <div className="flex items-center gap-2 select-none min-w-0">
      <div
        className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] ${
          onDark ? 'bg-[#FFFFFF]' : 'bg-[#1D4ED8]'
        }`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" className="h-6 w-6 sm:h-7 sm:w-7" fill="none">
          <rect x="4" y="8" width="28" height="19" rx="5" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.6" />
          <rect x="4" y="20" width="28" height="7" rx="2.5" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.6" />
          <rect x="8" y="11.5" width="8" height="6" rx="1.5" fill="#1D4ED8" stroke="#0F1D36" strokeWidth="1.4" />
          <rect x="20" y="11.5" width="8" height="6" rx="1.5" fill="#1D4ED8" stroke="#0F1D36" strokeWidth="1.4" />
          <circle cx="10.5" cy="23.5" r="1.8" fill="#FEF3C7" />
          <circle cx="25.5" cy="23.5" r="1.8" fill="#FEF3C7" />
          <rect x="8" y="27" width="6" height="4" rx="1.8" fill="#0F1D36" />
          <rect x="22" y="27" width="6" height="4" rx="1.8" fill="#0F1D36" />
        </svg>
      </div>
      {!compact && (
        <span
          className={`font-display text-base sm:text-xl font-extrabold tracking-tight leading-[1.35] py-0.5 whitespace-nowrap ${
            onDark ? 'text-white game-wordmark-shadow' : 'text-[#0F1D36]'
          }`}
        >
          أوتوبيس <span className={onDark ? 'text-[#FBBF24]' : 'text-[#1D4ED8]'}>كومبليت</span>
        </span>
      )}
    </div>
  );
};

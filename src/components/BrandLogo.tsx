import React from 'react';

export const BrandLogo: React.FC<{ onClick?: () => void }> = ({ onClick }) => {
  const content = (
    <span className="inline-flex items-center gap-1.5 sm:gap-2.5 min-w-0">
      <svg
        viewBox="0 0 40 40"
        width="32"
        height="32"
        fill="none"
        aria-hidden="true"
        className="w-7 h-7 min-[360px]:w-8 min-[360px]:h-8 sm:w-[34px] sm:h-[34px] shrink-0"
      >
        <rect x="2" y="2" width="36" height="36" rx="10" fill="#1D4ED8" stroke="#0F1D36" strokeWidth="2" />
        <rect x="8" y="10" width="24" height="17" rx="4" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="1.8" />
        <rect x="8" y="20" width="24" height="7" rx="2" fill="#F59E0B" stroke="#0F1D36" strokeWidth="1.8" />
        <rect x="11.5" y="12.5" width="7" height="5" rx="1" fill="#1D4ED8" />
        <rect x="21.5" y="12.5" width="7" height="5" rx="1" fill="#1D4ED8" />
        <circle cx="13" cy="23.5" r="1.4" fill="#FFFFFF" />
        <circle cx="27" cy="23.5" r="1.4" fill="#FFFFFF" />
        <rect x="11" y="27.5" width="4.5" height="3" rx="1" fill="#0F1D36" />
        <rect x="24.5" y="27.5" width="4.5" height="3" rx="1" fill="#0F1D36" />
      </svg>
      <span className="font-display text-sm min-[360px]:text-base sm:text-lg font-extrabold tracking-tight text-[#0F1D36] truncate">
        أوتوبيس كومبليت
      </span>
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center min-w-0 min-h-[44px] rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
      >
        {content}
      </button>
    );
  }

  return content;
};

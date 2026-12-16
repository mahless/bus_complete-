import React from 'react';
import type { AvatarId } from '../engine/types.ts';

export interface AvatarOption {
  id: AvatarId;
  label: string;
  bg: string;
  accent: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  { id: 'bus_captain', label: 'الكابتن', bg: '#DBEAFE', accent: '#1D4ED8' },
  { id: 'desert_fox', label: 'الثعلب', bg: '#FEF3C7', accent: '#D97706' },
  { id: 'falcon', label: 'الصقر', bg: '#E0E7FF', accent: '#4338CA' },
  { id: 'jasmine', label: 'ياسمين', bg: '#FCE7F3', accent: '#BE185D' },
  { id: 'nile_cat', label: 'قط النيل', bg: '#D1FAE5', accent: '#047857' },
  { id: 'lantern', label: 'الفانوس', bg: '#FFEDD5', accent: '#C2410C' },
  { id: 'compass', label: 'البوصلة', bg: '#CCFBF1', accent: '#0F766E' },
  { id: 'camel', label: 'رحّالة', bg: '#F3E8FF', accent: '#7E22CE' },
];

export const PlayerAvatar: React.FC<{
  avatarId: AvatarId;
  size?: number;
  className?: string;
}> = ({ avatarId, size = 44, className = '' }) => {
  const meta = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[0];

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#0F1D36]/20 select-none ${className}`}
      style={{ width: size, height: size, backgroundColor: meta.bg }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 48 48"
        width={Math.round(size * 0.76)}
        height={Math.round(size * 0.76)}
        fill="none"
      >
        {avatarId === 'bus_captain' && (
          <>
            <rect x="8" y="13" width="32" height="22" rx="6" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5" />
            <rect x="8" y="25" width="32" height="10" rx="3" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.5" />
            <rect x="13" y="17" width="9" height="6" rx="1.5" fill={meta.accent} />
            <rect x="26" y="17" width="9" height="6" rx="1.5" fill={meta.accent} />
            <circle cx="15" cy="30" r="2" fill="#FFFFFF" />
            <circle cx="33" cy="30" r="2" fill="#FFFFFF" />
            <rect x="12" y="35" width="6" height="4" rx="1.5" fill="#0F1D36" />
            <rect x="30" y="35" width="6" height="4" rx="1.5" fill="#0F1D36" />
          </>
        )}
        {avatarId === 'desert_fox' && (
          <>
            <path d="M10 12L19 20L12 24L10 12Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M38 12L29 20L36 24L38 12Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M12 22C12 16 36 16 36 22C36 31 28 38 24 38C20 38 12 31 12 22Z" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.5" />
            <path d="M16 27C16 27 20 35 24 35C28 35 32 27 32 27" fill="#FFFFFF" />
            <circle cx="19" cy="24" r="2" fill="#0F1D36" />
            <circle cx="29" cy="24" r="2" fill="#0F1D36" />
            <circle cx="24" cy="31" r="2.2" fill="#0F1D36" />
          </>
        )}
        {avatarId === 'falcon' && (
          <>
            <path d="M9 17L24 10L39 17L34 36L24 40L14 36L9 17Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M15 21L24 17L33 21L30 33L24 36L18 33L15 21Z" fill="#FFFFFF" />
            <path d="M24 26L20 32L24 34L28 32L24 26Z" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2" strokeLinejoin="round" />
            <circle cx="19" cy="23" r="2" fill="#0F1D36" />
            <circle cx="29" cy="23" r="2" fill="#0F1D36" />
          </>
        )}
        {avatarId === 'jasmine' && (
          <>
            <circle cx="24" cy="14" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="14" cy="22" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="34" cy="22" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="18" cy="33" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="30" cy="33" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="24" cy="24" r="6" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.2" />
          </>
        )}
        {avatarId === 'nile_cat' && (
          <>
            <path d="M13 11L20 18H12L13 11Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M35 11L28 18H36L35 11Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="2.2" strokeLinejoin="round" />
            <rect x="12" y="17" width="24" height="21" rx="10" fill={meta.accent} stroke="#0F1D36" strokeWidth="2.5" />
            <circle cx="19" cy="25" r="2.2" fill="#FFFFFF" />
            <circle cx="29" cy="25" r="2.2" fill="#FFFFFF" />
            <path d="M21 31Q24 34 27 31" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}
        {avatarId === 'lantern' && (
          <>
            <path d="M20 10H28L31 15H17L20 10Z" fill="#0F1D36" />
            <path d="M15 15H33L36 28L30 37H18L12 28L15 15Z" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M20 19H28L30 27L26 33H22L18 27L20 19Z" fill="#FEF3C7" />
            <line x1="24" y1="6" x2="24" y2="10" stroke="#0F1D36" strokeWidth="2.5" strokeLinecap="round" />
          </>
        )}
        {avatarId === 'compass' && (
          <>
            <circle cx="24" cy="24" r="14" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5" />
            <path d="M24 13L28 24L24 27L20 24L24 13Z" fill="#DC2626" stroke="#0F1D36" strokeWidth="1.8" strokeLinejoin="round" />
            <path d="M24 35L20 24L24 21L28 24L24 35Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="1.8" strokeLinejoin="round" />
            <circle cx="24" cy="24" r="2" fill="#FFFFFF" />
          </>
        )}
        {avatarId === 'camel' && (
          <>
            <path d="M10 35V24C10 19 14 17 17 19C19 15 24 14 27 18C30 16 35 18 36 23V35" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="33" cy="14" r="4" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="34.5" cy="13.5" r="1.2" fill="#0F1D36" />
            <line x1="10" y1="35" x2="38" y2="35" stroke="#0F1D36" strokeWidth="2.5" strokeLinecap="round" />
          </>
        )}
      </svg>
    </span>
  );
};

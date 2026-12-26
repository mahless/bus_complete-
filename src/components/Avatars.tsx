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
  { id: 'falcon', label: 'عنكبوت', bg: '#FEE2E2', accent: '#DC2626' },
  { id: 'jasmine', label: 'ياسمين', bg: '#FCE7F3', accent: '#BE185D' },
  { id: 'nile_cat', label: 'باتمان', bg: '#E2E8F0', accent: '#0F1D36' },
  { id: 'compass', label: 'البوصلة', bg: '#CCFBF1', accent: '#0F766E' },
];

export const PlayerAvatar: React.FC<{
  avatarId: AvatarId;
  size?: number;
  className?: string;
}> = ({ avatarId, size = 44, className = '' }) => {
  const meta = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[0];
  const resolvedId = meta.id;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border-2 border-[#0F1D36] shadow-[0_2px_0_rgba(15,29,54,0.28)] select-none ${className}`}
      style={{ width: size, height: size, backgroundColor: meta.bg }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 48 48"
        width={Math.round(size * 0.76)}
        height={Math.round(size * 0.76)}
        fill="none"
      >
        {resolvedId === 'bus_captain' && (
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
        {resolvedId === 'desert_fox' && (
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
        {resolvedId === 'falcon' && (
          <>
            <path
              d="M24 9C16.2 9 11.5 14.5 11.5 23C11.5 32.2 17 39 24 39C31 39 36.5 32.2 36.5 23C36.5 14.5 31.8 9 24 9Z"
              fill={meta.accent}
              stroke="#0F1D36"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            {/* Classic mask web lines */}
            <path
              d="M24 9V39M13.5 16L24 23.5L34.5 16M12.2 30L24 24L35.8 30"
              stroke="#0F1D36"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            <path
              d="M17.5 11.8Q24 16.5 30.5 11.8M17 35.8Q24 30.2 31 35.8"
              stroke="#0F1D36"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            {/* Iconic angled white eyes with dark rim */}
            <path
              d="M14.8 19.6Q18.8 18.2 22.6 24Q19 27.6 15.2 25.4Q14 23 14.8 19.6Z"
              fill="#FFFFFF"
              stroke="#0F1D36"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M33.2 19.6Q29.2 18.2 25.4 24Q29 27.6 32.8 25.4Q34 23 33.2 19.6Z"
              fill="#FFFFFF"
              stroke="#0F1D36"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </>
        )}
        {resolvedId === 'jasmine' && (
          <>
            <circle cx="24" cy="14" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="14" cy="22" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="34" cy="22" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="18" cy="33" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="30" cy="33" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.2" />
            <circle cx="24" cy="24" r="6" fill="#F59E0B" stroke="#0F1D36" strokeWidth="2.2" />
          </>
        )}
        {resolvedId === 'nile_cat' && (
          <>
            <path
              d="M13 8L18 18H30L35 8L36 27C36 34.5 30.5 39 24 39C17.5 39 12 34.5 12 27L13 8Z"
              fill="#1E293B"
              stroke="#0F1D36"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <path
              d="M16.5 23.5L22.2 26L17.2 27.4Z"
              fill="#FFFFFF"
            />
            <path
              d="M31.5 23.5L25.8 26L30.8 27.4Z"
              fill="#FFFFFF"
            />
            <path
              d="M17.5 31.2Q24 30.2 30.5 31.2L29.2 36.2Q24 38.6 18.8 36.2Z"
              fill="#FDE68A"
              stroke="#0F1D36"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M21 34.3H27"
              stroke="#0F1D36"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </>
        )}
        {resolvedId === 'compass' && (
          <>
            <circle cx="24" cy="24" r="14" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5" />
            <path d="M24 13L28 24L24 27L20 24L24 13Z" fill="#DC2626" stroke="#0F1D36" strokeWidth="1.8" strokeLinejoin="round" />
            <path d="M24 35L20 24L24 21L28 24L24 35Z" fill={meta.accent} stroke="#0F1D36" strokeWidth="1.8" strokeLinejoin="round" />
            <circle cx="24" cy="24" r="2" fill="#FFFFFF" />
          </>
        )}
      </svg>
    </span>
  );
};

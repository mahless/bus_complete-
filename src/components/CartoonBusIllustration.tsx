import React from 'react';

interface CartoonBusIllustrationProps {
  className?: string;
}

/**
 * Lightweight inline 2D cartoon bus SVG strictly using the official icon palette:
 * Primary Blue (#1D4ED8), Deep Blue (#163A9E), Light Blue (#DBEAFE / #93C5FD / #EFF6FF),
 * Deep Navy (#0F1D36), Amber (#F59E0B / #FBBF24 / #FEF3C7), and White (#FFFFFF).
 */
export const CartoonBusIllustration: React.FC<CartoonBusIllustrationProps> = ({
  className = '',
}) => {
  return (
    <svg
      viewBox="0 0 420 215"
      role="img"
      aria-label="أتوبيس كرتوني أزرق وأصفر يسير في الطريق مع مكعبات حروف عربية"
      className={`w-full h-auto block select-none ${className}`}
      fill="none"
    >
      {/* Sky Backdrop */}
      <rect width="420" height="215" rx="0" fill="#DBEAFE" />

      {/* Bright Sun */}
      <circle cx="352" cy="48" r="24" fill="#FBBF24" stroke="#0F1D36" strokeWidth="3.5" />
      <circle cx="344" cy="40" r="6" fill="#FEF3C7" />

      {/* Soft Cartoon Clouds */}
      <g>
        <path
          d="M52 54C52 44 61 36 72 37C76 28 86 24 96 27C104 20 118 22 123 32C132 33 138 41 138 50C138 57 132 62 124 62H64C57 62 52 58 52 54Z"
          fill="#FFFFFF"
          stroke="#0F1D36"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M214 40C214 33 221 27 229 28C233 21 244 20 250 26C257 25 264 31 264 38C264 43 260 47 255 47H222C217 47 214 44 214 40Z"
          fill="#EFF6FF"
          stroke="#0F1D36"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
      </g>

      {/* Distant Stylized City Skyline (Light Blue silhouettes) */}
      <g stroke="#0F1D36" strokeWidth="2.8" strokeLinejoin="round">
        <rect x="20" y="96" width="44" height="68" rx="6" fill="#93C5FD" />
        <rect x="74" y="76" width="52" height="88" rx="6" fill="#EFF6FF" />
        <rect x="292" y="88" width="46" height="76" rx="6" fill="#93C5FD" />
        <rect x="348" y="68" width="52" height="96" rx="6" fill="#EFF6FF" />
        {/* Tiny building windows */}
        <rect x="86" y="90" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="104" y="90" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="86" y="109" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="104" y="109" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="360" y="82" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="378" y="82" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="360" y="102" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
        <rect x="378" y="102" width="10" height="10" rx="2" fill="#DBEAFE" strokeWidth="2" />
      </g>

      {/* Bus Stop Signpost (Right Side) */}
      <g>
        <rect x="36" y="90" width="6" height="78" fill="#0F1D36" rx="3" />
        <rect x="18" y="68" width="42" height="28" rx="8" fill="#F59E0B" stroke="#0F1D36" strokeWidth="3" />
        <circle cx="39" cy="82" r="7" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5" />
        <rect x="35" y="79" width="8" height="5" rx="1" fill="#1D4ED8" />
      </g>

      {/* Asphalt Road */}
      <rect x="0" y="160" width="420" height="55" fill="#0F1D36" />
      <rect x="0" y="156" width="420" height="7" fill="#163A9E" />
      {/* Road Dashed Amber Lane */}
      <g fill="#FBBF24">
        <rect x="14" y="185" width="44" height="7" rx="3.5" />
        <rect x="92" y="185" width="44" height="7" rx="3.5" />
        <rect x="170" y="185" width="44" height="7" rx="3.5" />
        <rect x="248" y="185" width="44" height="7" rx="3.5" />
        <rect x="326" y="185" width="44" height="7" rx="3.5" />
        <rect x="404" y="185" width="24" height="7" rx="3.5" />
      </g>

      {/* Motion Speed Lines Behind Bus */}
      <g stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" opacity="0.9">
        <line x1="306" y1="118" x2="334" y2="118" />
        <line x1="312" y1="133" x2="348" y2="133" />
        <line x1="308" y1="147" x2="328" y2="147" />
      </g>

      {/* Floating Arabic Letter Cubes */}
      <g transform="translate(132 22) rotate(-8)">
        <rect x="2" y="4" width="38" height="38" rx="10" fill="#0F1D36" />
        <rect width="38" height="38" rx="10" fill="#1D4ED8" stroke="#0F1D36" strokeWidth="3" />
        <text
          x="19"
          y="26"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="'Baloo Bhaijaan 2', sans-serif"
          fontSize="21"
          fontWeight="800"
        >
          أ
        </text>
      </g>

      <g transform="translate(274 28) rotate(9)">
        <rect x="2" y="4" width="36" height="36" rx="10" fill="#0F1D36" />
        <rect width="36" height="36" rx="10" fill="#FBBF24" stroke="#0F1D36" strokeWidth="3" />
        <text
          x="18"
          y="25"
          textAnchor="middle"
          fill="#0F1D36"
          fontFamily="'Baloo Bhaijaan 2', sans-serif"
          fontSize="20"
          fontWeight="800"
        >
          م
        </text>
      </g>

      <g transform="translate(184 14) rotate(4)">
        <rect x="2" y="3" width="30" height="30" rx="8" fill="#0F1D36" />
        <rect width="30" height="30" rx="8" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.8" />
        <text
          x="15"
          y="21"
          textAnchor="middle"
          fill="#1D4ED8"
          fontFamily="'Baloo Bhaijaan 2', sans-serif"
          fontSize="17"
          fontWeight="800"
        >
          ب
        </text>
      </g>

      {/* Main Cartoon Bus — Facing Left (RTL Forward Motion!) */}
      <g>
        {/* Ground Contact Shadow */}
        <ellipse cx="195" cy="171" rx="108" ry="8" fill="#0F1D36" opacity="0.45" />

        {/* Roof Rack / Destination Sign */}
        <rect x="148" y="65" width="76" height="14" rx="6" fill="#F59E0B" stroke="#0F1D36" strokeWidth="3.5" />
        <rect x="160" y="70" width="52" height="4" rx="2" fill="#FEF3C7" />

        {/* Main Bus Body */}
        <rect x="92" y="76" width="212" height="84" rx="20" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="4" />

        {/* Blue Roof Cap */}
        <path
          d="M112 76H284C295 76 304 85 304 96V98H92V96C92 85 101 76 112 76Z"
          fill="#1D4ED8"
          stroke="#0F1D36"
          strokeWidth="4"
        />

        {/* Amber Lower Band */}
        <path
          d="M92 132H304V140C304 151 295 160 284 160H112C101 160 92 151 92 140V132Z"
          fill="#F59E0B"
          stroke="#0F1D36"
          strokeWidth="4"
        />

        {/* Side Stripe Detail */}
        <rect x="94" y="139" width="208" height="5" fill="#FBBF24" />

        {/* Windows Row */}
        <g stroke="#0F1D36" strokeWidth="3.2">
          {/* Front Windshield */}
          <path d="M104 103H138V126H100V111C100 106.5 101.8 103 104 103Z" fill="#93C5FD" strokeLinejoin="round" />
          {/* Passenger Window 1 */}
          <rect x="148" y="103" width="42" height="23" rx="5" fill="#1D4ED8" />
          {/* Passenger Window 2 */}
          <rect x="198" y="103" width="42" height="23" rx="5" fill="#1D4ED8" />
          {/* Passenger Window 3 */}
          <rect x="248" y="103" width="42" height="23" rx="5" fill="#1D4ED8" />
        </g>

        {/* Window Glass Highlights */}
        <g stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" opacity="0.65">
          <line x1="110" y1="109" x2="118" y2="109" />
          <line x1="154" y1="109" x2="168" y2="109" />
          <line x1="204" y1="109" x2="218" y2="109" />
          <line x1="254" y1="109" x2="268" y2="109" />
        </g>

        {/* Cheerful Eyes / Headlight Face */}
        <circle cx="101" cy="147" r="7" fill="#FEF3C7" stroke="#0F1D36" strokeWidth="3" />
        <path d="M90 144L64 136L64 157L90 150Z" fill="#FEF3C7" opacity="0.45" />

        {/* Front & Rear Bumpers */}
        <rect x="85" y="149" width="14" height="9" rx="4" fill="#0F1D36" />
        <rect x="296" y="149" width="14" height="9" rx="4" fill="#0F1D36" />

        {/* Rear Tail Light (Amber-Dark tone, keeping green/red strictly semantic!) */}
        <rect x="296" y="135" width="7" height="10" rx="2" fill="#D97706" stroke="#0F1D36" strokeWidth="2" />

        {/* Wheels */}
        <g>
          <circle cx="142" cy="161" r="18" fill="#0F1D36" />
          <circle cx="142" cy="161" r="9.5" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5" />
          <circle cx="142" cy="161" r="3.5" fill="#F59E0B" />

          <circle cx="256" cy="161" r="18" fill="#0F1D36" />
          <circle cx="256" cy="161" r="9.5" fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5" />
          <circle cx="256" cy="161" r="3.5" fill="#F59E0B" />
        </g>

        {/* Side Exhaust Puff (Cartoon White) */}
        <g fill="#FFFFFF" stroke="#0F1D36" strokeWidth="2.5">
          <circle cx="318" cy="158" r="7" />
          <circle cx="332" cy="153" r="9" />
          <circle cx="348" cy="149" r="5" />
        </g>
      </g>
    </svg>
  );
};

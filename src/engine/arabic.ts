/**
 * Arabic text normalization & playable letter utilities for «أوتوبيس كومبليت».
 * Pure functions decoupled from React and server runtime.
 */

export const PLAYABLE_ARABIC_LETTERS: readonly string[] = [
  'أ',
  'ب',
  'ت',
  'ث',
  'ج',
  'ح',
  'خ',
  'د',
  'ر',
  'ز',
  'س',
  'ش',
  'ص',
  'ض',
  'ط',
  'ع',
  'غ',
  'ف',
  'ق',
  'ك',
  'ل',
  'م',
  'ن',
  'ه',
  'و',
  'ي',
] as const;

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL_REGEX = /\u0640/g;
const NON_WORD_PUNCTUATION_REGEX = /[^\u0621-\u064A0-9a-zA-Z\s]/g;

/**
 * Normalizes an Arabic letter for fair comparison:
 * - أ، إ، آ، ٱ -> ا
 * - ة -> ه
 * - ى -> ي
 * - ؤ -> و
 * - ئ -> ي
 */
export function normalizeArabicChar(char: string): string {
  if (!char) return '';
  const cleaned = char.replace(ARABIC_DIACRITICS_REGEX, '').replace(TATWEEL_REGEX, '');
  switch (cleaned) {
    case 'أ':
    case 'إ':
    case 'آ':
    case 'ٱ':
      return 'ا';
    case 'ة':
      return 'ه';
    case 'ى':
      return 'ي';
    case 'ؤ':
      return 'و';
    case 'ئ':
      return 'ي';
    default:
      return cleaned;
  }
}

/**
 * Normalizes a full Arabic answer string for duplicate detection and comparison:
 * - Strips diacritics (tashkeel) and tatweel
 * - Normalizes Alef variants, Teh Marbuta, and Alef Maksura
 * - Removes punctuation and collapses repeated whitespace
 * - Lowercases any Latin characters
 */
export function normalizeArabicAnswer(raw: string): string {
  if (!raw) return '';
  const stripped = raw
    .trim()
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(TATWEEL_REGEX, '')
    .replace(NON_WORD_PUNCTUATION_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) return '';

  let result = '';
  for (const ch of stripped) {
    result += normalizeArabicChar(ch);
  }
  return result.toLowerCase();
}

/**
 * Strips leading "ال" (definite article) only when checking starting letter?
 * In classic Autobus Complete, players must start with the target letter directly,
 * e.g. for 'أ' -> 'أحمد' or 'اسد'. We compare the first letter normalized.
 */
export function extractStartingArabicLetter(raw: string): string {
  const normalized = normalizeArabicAnswer(raw);
  if (!normalized) return '';
  return normalized[0] ?? '';
}

export function doesAnswerStartWithLetter(rawAnswer: string, targetLetter: string): boolean {
  const startChar = extractStartingArabicLetter(rawAnswer);
  if (!startChar) return false;
  const targetNorm = normalizeArabicChar(targetLetter.trim()[0] ?? '');
  return startChar === targetNorm;
}

/**
 * Returns an unbiased random integer in [0, max) using Web Crypto / Node Crypto when available,
 * falling back to Math.random only in restricted environments.
 */
export function getSecureRandomInt(max: number, randomFn?: () => number): number {
  if (!Number.isFinite(max) || max <= 1) return 0;
  const bound = Math.floor(max);

  if (randomFn) {
    return Math.min(bound - 1, Math.max(0, Math.floor(randomFn() * bound)));
  }

  const cryptoObj =
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
      ? globalThis.crypto
      : null;

  if (cryptoObj) {
    const uint32Range = 0x100000000;
    const limit = uint32Range - (uint32Range % bound);
    const buf = new Uint32Array(1);
    for (let attempt = 0; attempt < 16; attempt++) {
      cryptoObj.getRandomValues(buf);
      if (buf[0] < limit) {
        return buf[0] % bound;
      }
    }
  }

  return Math.min(bound - 1, Math.max(0, Math.floor(Math.random() * bound)));
}

const PLAYABLE_BY_NORMALIZED = new Map<string, string>(
  PLAYABLE_ARABIC_LETTERS.map((letter) => [normalizeArabicChar(letter), letter]),
);

/**
 * Sanitizes an external list of recently used letters into valid unique playable letters,
 * keeping their order and capping length so storage never grows unbounded.
 */
export function sanitizeUsedLetters(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const norm = normalizeArabicChar(item.trim()[0] ?? '');
    const canonical = PLAYABLE_BY_NORMALIZED.get(norm);
    if (!canonical || seen.has(norm)) continue;
    seen.add(norm);
    cleaned.push(canonical);
  }
  return cleaned.slice(-PLAYABLE_ARABIC_LETTERS.length);
}

/**
 * Picks the next random playable Arabic letter without repeating any letter in the current
 * cycle. Once all 26 letters have been played, starts a fresh random cycle excluding the
 * very last played letter so consecutive rounds never repeat.
 */
export function pickNextArabicLetter(
  usedLetters: string[] = [],
  randomFn?: () => number,
): { letter: string; nextUsedLetters: string[] } {
  const cleanUsed = sanitizeUsedLetters(usedLetters);
  const usedSet = new Set(cleanUsed.map((l) => normalizeArabicChar(l)));
  const available = PLAYABLE_ARABIC_LETTERS.filter((l) => !usedSet.has(normalizeArabicChar(l)));

  if (available.length > 0) {
    const letter = available[getSecureRandomInt(available.length, randomFn)];
    return {
      letter,
      nextUsedLetters: [...cleanUsed, letter],
    };
  }

  // All 26 letters exhausted -> begin a fresh cycle while avoiding the immediately preceding letter
  const lastNorm = cleanUsed.length > 0 ? normalizeArabicChar(cleanUsed[cleanUsed.length - 1]) : '';
  const freshPool = PLAYABLE_ARABIC_LETTERS.filter((l) => normalizeArabicChar(l) !== lastNorm);
  const pool = freshPool.length > 0 ? freshPool : PLAYABLE_ARABIC_LETTERS;
  const letter = pool[getSecureRandomInt(pool.length, randomFn)];
  return {
    letter,
    nextUsedLetters: [letter],
  };
}

/**
 * Picks a random playable Arabic letter, avoiding letters already used in the match
 * until all letters are exhausted.
 */
export function pickRandomArabicLetter(
  usedLetters: string[] = [],
  randomFn?: () => number,
): string {
  return pickNextArabicLetter(usedLetters, randomFn).letter;
}

/**
 * Sanitizes raw user text input (max length + trims control chars).
 */
export function sanitizeAnswerText(raw: unknown, maxLength = 60): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

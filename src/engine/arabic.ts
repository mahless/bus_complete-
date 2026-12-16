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
 * Picks a random playable Arabic letter, avoiding letters already used in the match
 * until all letters are exhausted.
 */
export function pickRandomArabicLetter(
  usedLetters: string[] = [],
  randomFn: () => number = Math.random,
): string {
  const usedSet = new Set(usedLetters.map((l) => normalizeArabicChar(l)));
  const available = PLAYABLE_ARABIC_LETTERS.filter((l) => !usedSet.has(normalizeArabicChar(l)));
  const pool = available.length > 0 ? available : PLAYABLE_ARABIC_LETTERS;
  const index = Math.floor(randomFn() * pool.length);
  return pool[Math.min(index, pool.length - 1)];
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

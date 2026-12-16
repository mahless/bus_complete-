import type { Category } from './types.ts';
import { normalizeArabicAnswer } from './arabic.ts';

export const MAX_CATEGORIES = 12;
export const MIN_CATEGORIES = 2;
export const MAX_CATEGORY_LABEL_LENGTH = 24;

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat_boy', label: 'ولد', isDefault: true },
  { id: 'cat_girl', label: 'بنت', isDefault: true },
  { id: 'cat_animal', label: 'حيوان', isDefault: true },
  { id: 'cat_plant', label: 'نبات', isDefault: true },
  { id: 'cat_object', label: 'جماد', isDefault: true },
  { id: 'cat_country', label: 'بلاد', isDefault: true },
];

export function cloneDefaultCategories(): Category[] {
  return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
}

export function sanitizeCategoryLabel(label: string): string {
  return label
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CATEGORY_LABEL_LENGTH);
}

export function validateCategoriesList(categories: Category[]): {
  valid: boolean;
  error?: string;
  sanitized: Category[];
} {
  if (!Array.isArray(categories)) {
    return { valid: false, error: 'قائمة التصنيفات غير صالحة.', sanitized: [] };
  }

  const seenNormalized = new Set<string>();
  const sanitized: Category[] = [];

  for (let i = 0; i < categories.length; i++) {
    const item = categories[i];
    const cleanLabel = sanitizeCategoryLabel(typeof item?.label === 'string' ? item.label : '');
    if (!cleanLabel) {
      return { valid: false, error: 'لا يمكن ترك اسم التصنيف فارغًا.', sanitized: [] };
    }
    const norm = normalizeArabicAnswer(cleanLabel);
    if (seenNormalized.has(norm)) {
      return { valid: false, error: `التصنيف «${cleanLabel}» مكرر بالفعل.`, sanitized: [] };
    }
    seenNormalized.add(norm);
    sanitized.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : `cat_custom_${i + 1}`,
      label: cleanLabel,
      isDefault: Boolean(item.isDefault),
    });
  }

  if (sanitized.length < MIN_CATEGORIES) {
    return {
      valid: false,
      error: `يجب أن تحتوي الغرفة على ${MIN_CATEGORIES} تصنيفات على الأقل.`,
      sanitized: [],
    };
  }

  if (sanitized.length > MAX_CATEGORIES) {
    return {
      valid: false,
      error: `الحد الأقصى هو ${MAX_CATEGORIES} تصنيفًا في الجولة الواحدة.`,
      sanitized: [],
    };
  }

  return { valid: true, sanitized };
}

export function addCustomCategory(
  existing: Category[],
  rawLabel: string,
  idGenerator: () => string = () => `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
): { ok: true; categories: Category[] } | { ok: false; error: string } {
  const cleanLabel = sanitizeCategoryLabel(rawLabel);
  if (!cleanLabel) {
    return { ok: false, error: 'أدخل اسم التصنيف أولًا.' };
  }
  if (existing.length >= MAX_CATEGORIES) {
    return { ok: false, error: `وصلت إلى الحد الأقصى (${MAX_CATEGORIES} تصنيفات).` };
  }
  const norm = normalizeArabicAnswer(cleanLabel);
  if (existing.some((c) => normalizeArabicAnswer(c.label) === norm)) {
    return { ok: false, error: `التصنيف «${cleanLabel}» موجود بالفعل.` };
  }
  const next: Category[] = [
    ...existing,
    { id: idGenerator(), label: cleanLabel, isDefault: false },
  ];
  return { ok: true, categories: next };
}

export function updateCategoryLabel(
  existing: Category[],
  categoryId: string,
  rawLabel: string,
): { ok: true; categories: Category[] } | { ok: false; error: string } {
  const cleanLabel = sanitizeCategoryLabel(rawLabel);
  if (!cleanLabel) {
    return { ok: false, error: 'لا يمكن ترك اسم التصنيف فارغًا.' };
  }
  const norm = normalizeArabicAnswer(cleanLabel);
  const duplicate = existing.some(
    (c) => c.id !== categoryId && normalizeArabicAnswer(c.label) === norm,
  );
  if (duplicate) {
    return { ok: false, error: `التصنيف «${cleanLabel}» موجود بالفعل.` };
  }
  return {
    ok: true,
    categories: existing.map((c) => (c.id === categoryId ? { ...c, label: cleanLabel } : c)),
  };
}

export function removeCategory(
  existing: Category[],
  categoryId: string,
): { ok: true; categories: Category[] } | { ok: false; error: string } {
  if (existing.length <= MIN_CATEGORIES) {
    return { ok: false, error: `يجب الإبقاء على ${MIN_CATEGORIES} تصنيفات على الأقل.` };
  }
  return {
    ok: true,
    categories: existing.filter((c) => c.id !== categoryId),
  };
}

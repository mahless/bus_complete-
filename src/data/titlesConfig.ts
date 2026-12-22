export type TitleId = 'fast' | 'knowledge' | 'bluffer';

export type TitleTier = 'none' | 'bronze' | 'silver' | 'gold';

export type UnlockedTitleTier = Exclude<TitleTier, 'none'>;

export interface TitleTierThresholds {
  bronze: number;
  silver: number;
  gold: number;
}

export interface TitleDefinition {
  id: TitleId;
  name: string;
  shortDescription: string;
  ruleSummary: string;
  requiresWin: boolean;
  /** Minimum % (0–100) of ALL match slots that must be correct AND unique, or null if not required */
  minUniqueCorrectPercent: number | null;
  /** Minimum % (0–100) of ALL match slots that must be wrong, or null if not required */
  minWrongPercent: number | null;
  /** True when the player must press «أتوبيس كومبليت» before timeout in strictly more than half of match rounds */
  requiresMajorityAutobusPress: boolean;
  /** True when the player must have ZERO empty slots across the entire match */
  requiresNoEmptySlots: boolean;
  thresholds: TitleTierThresholds;
}

/**
 * Single centralized configuration for the «أوتوبيس كومبليت» Titles system.
 * All thresholds, percentages, tier labels, and match eligibility rules live here.
 */
export const TITLES_CONFIG = {
  /** Minimum players required in a completed match for it to count toward any title */
  minPlayersPerMatch: 3,

  /** Ordered progression tiers (excluding 'none') */
  tierOrder: ['bronze', 'silver', 'gold'] as readonly UnlockedTitleTier[],

  /** Numeric rank used to compare tiers */
  tierRank: {
    none: 0,
    bronze: 1,
    silver: 2,
    gold: 3,
  } as Record<TitleTier, number>,

  /** Arabic labels for each tier */
  tierLabels: {
    none: 'غير مفتوح',
    bronze: 'برونزي',
    silver: 'فضي',
    gold: 'ذهبي',
  } as Record<TitleTier, string>,

  /** Adjective form used in announcements (e.g. "أحمد حصل على لقب السريع الذهبي") */
  tierAdjectives: {
    bronze: 'البرونزي',
    silver: 'الفضي',
    gold: 'الذهبي',
  } as Record<UnlockedTitleTier, string>,

  /** All 3 titles and their exact server-evaluated conditions */
  titles: [
    {
      id: 'fast',
      name: 'السريع',
      shortDescription: 'الفوز مع ضغط أوتوبيس كومبليت قبل الوقت في أغلب الجولات وإجابات فريدة متقنة.',
      ruleSummary: 'فوز + ضغط أوتوبيس قبل الوقت في أغلب الجولات + 70% على الأقل إجابات صحيحة وفريدة من كل الخانات',
      requiresWin: true,
      minUniqueCorrectPercent: 70,
      minWrongPercent: null,
      requiresMajorityAutobusPress: true,
      requiresNoEmptySlots: false,
      thresholds: {
        bronze: 5,
        silver: 10,
        gold: 20,
      },
    },
    {
      id: 'knowledge',
      name: 'خبير المعلومات',
      shortDescription: 'الفوز بأعلى دقة ممكنة في الإجابات الصحيحة والفريدة عبر كل خانات المباراة.',
      ruleSummary: 'فوز + 90% على الأقل إجابات صحيحة وفريدة من كل الخانات (والخانة الفارغة ليست صحيحة)',
      requiresWin: true,
      minUniqueCorrectPercent: 90,
      minWrongPercent: null,
      requiresMajorityAutobusPress: false,
      requiresNoEmptySlots: false,
      thresholds: {
        bronze: 5,
        silver: 10,
        gold: 20,
      },
    },
    {
      id: 'bluffer',
      name: 'الهبيد',
      shortDescription: 'ملء جميع الخانات دون ترك أي خانة فارغة مع نسبة عالية من الإجابات الخاطئة.',
      ruleSummary: 'إكمال المباراة (دون شرط الفوز) + 80% على الأقل إجابات خاطئة + صفر خانات فارغة',
      requiresWin: false,
      minUniqueCorrectPercent: null,
      minWrongPercent: 80,
      requiresMajorityAutobusPress: false,
      requiresNoEmptySlots: true,
      thresholds: {
        bronze: 5,
        silver: 10,
        gold: 20,
      },
    },
  ] as readonly TitleDefinition[],
} as const;

export const TITLE_IDS: readonly TitleId[] = TITLES_CONFIG.titles.map((t) => t.id);

export const TITLE_BY_ID: Record<TitleId, TitleDefinition> = TITLES_CONFIG.titles.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<TitleId, TitleDefinition>,
);

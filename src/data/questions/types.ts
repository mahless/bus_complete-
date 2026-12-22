/**
 * Extensible schema for the «أوتوبيس كومبليت» Surprise Challenge Question Bank.
 * Separated completely from game engine and UI so new categories and questions
 * can be added without modifying core game logic.
 */

export type QuestionCategoryId = 'geography' | 'science' | 'islamic';

export type QuestionType =
  | 'open_letter'
  | 'multiple_choice'
  | 'direct_answer'
  | 'recall_example';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface QuestionCategoryMeta {
  id: QuestionCategoryId;
  label: string;
  description: string;
}

export interface ChallengeQuestion {
  /** Globally unique identifier (e.g. geo_001, sci_001, isl_001) */
  id: string;
  /** Knowledge domain ID */
  category: QuestionCategoryId;
  /** Gameplay interaction style */
  type: QuestionType;
  /** Clear Arabic prompt appropriate for ages 20 and under (teens & young adults) */
  question: string;
  /** Canonical primary answer shown to host (and revealed after challenge ends) */
  correctAnswer: string;
  /** Additional valid accepted answers (especially for open_letter / recall_example / direct_answer) */
  acceptedAnswers?: string[];
  /** Strictly 3 choices for multiple_choice questions */
  options?: [string, string, string];
  /** Target starting Arabic letter when relevant to open_letter / recall_example */
  targetLetter?: string;
  /** Relative difficulty level */
  difficulty: QuestionDifficulty;
  /** Authoritative reference or educational source */
  source: string;
}

export const QUESTION_CATEGORIES: readonly QuestionCategoryMeta[] = [
  {
    id: 'geography',
    label: 'الجغرافيا',
    description: 'الدول والعواصم، القارات، الأنهار، البحار، المحيطات، الجبال، الغابات، والمعالم',
  },
  {
    id: 'science',
    label: 'العلوم',
    description: 'جسم الإنسان، الحيوانات، النباتات، الفضاء، الظواهر الطبيعية، الفيزياء، الكيمياء، والاختراعات',
  },
  {
    id: 'islamic',
    label: 'الدين الإسلامي',
    description: 'القرآن الكريم، الأنبياء والرسل، السيرة النبوية، الصحابة، العبادات، وأركان الإسلام والإيمان',
  },
] as const;

export const QUESTION_CATEGORY_LABEL_MAP: Record<QuestionCategoryId, string> = {
  geography: 'الجغرافيا',
  science: 'العلوم',
  islamic: 'الدين الإسلامي',
};

export const QUESTION_TYPE_LABEL_MAP: Record<QuestionType, string> = {
  open_letter: 'إجابة مفتوحة بحرف',
  multiple_choice: 'اختيار من متعدد',
  direct_answer: 'إجابة مباشرة',
  recall_example: 'اذكر مثالًا',
};

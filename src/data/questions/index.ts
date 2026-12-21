import { GEOGRAPHY_QUESTIONS } from './geography.ts';
import { ISLAMIC_QUESTIONS } from './islamic.ts';
import { SCIENCE_QUESTIONS } from './science.ts';
import {
  QUESTION_CATEGORIES,
  QUESTION_CATEGORY_LABEL_MAP,
  QUESTION_TYPE_LABEL_MAP,
  type ChallengeQuestion,
  type QuestionCategoryId,
  type QuestionCategoryMeta,
  type QuestionDifficulty,
  type QuestionType,
} from './types.ts';

/**
 * Combined, extensible Arabic question bank for «أوتوبيس كومبليت» Surprise Challenges.
 * Adding a new domain requires only creating its data file and adding it to this array.
 */
export const QUESTION_BANK: readonly ChallengeQuestion[] = [
  ...GEOGRAPHY_QUESTIONS,
  ...SCIENCE_QUESTIONS,
  ...ISLAMIC_QUESTIONS,
];

const QUESTION_BY_ID = new Map<string, ChallengeQuestion>(
  QUESTION_BANK.map((q) => [q.id, q]),
);

export function getQuestionById(id: string): ChallengeQuestion | undefined {
  return QUESTION_BY_ID.get(id);
}

export function getQuestionsByCategory(
  category: QuestionCategoryId,
): readonly ChallengeQuestion[] {
  return QUESTION_BANK.filter((q) => q.category === category);
}

export {
  GEOGRAPHY_QUESTIONS,
  ISLAMIC_QUESTIONS,
  QUESTION_CATEGORIES,
  QUESTION_CATEGORY_LABEL_MAP,
  QUESTION_TYPE_LABEL_MAP,
  SCIENCE_QUESTIONS,
};
export type {
  ChallengeQuestion,
  QuestionCategoryId,
  QuestionCategoryMeta,
  QuestionDifficulty,
  QuestionType,
};

import type { Question } from '../types';
import { questions } from './knowledge';
import type { PracticeGroup } from './practiceGroups';

/**
 * 试用专用题不进入主 12 题目录，也不出现在普通题组里。
 * 只有 ?trial=1 的试用模式会使用这组题，避免改变首页与既有题组的计数。
 */
export const TRIAL_STUDENT_IDS = ['S01', 'S02', 'S03', 'S04', 'S05'] as const;

export type TrialStudentId = typeof TRIAL_STUDENT_IDS[number];

export const TRIAL_QUESTIONS: Question[] = [
  {
    id: 'trial-function-transfer',
    stem: '已知 g(x)=x²-4x+1，求 g(-2)',
    correctAnswer: '13',
    subject: '高中数学',
    difficulty: '基础',
    module: '函数',
    estimatedSeconds: 60,
  },
  {
    id: 'trial-set-union-complement',
    stem: '设 U={1,2,3,4,5}，A={1,2}，B={2,3}，求 U\\(A∪B)',
    correctAnswer: '{4,5}',
    subject: '高中数学',
    difficulty: '基础',
    module: '集合',
    estimatedSeconds: 90,
  },
];

export const TRIAL_QUESTION_IDS = [
  'function-negative-input',
  'set-complement-intersection',
  'trial-function-transfer',
  'trial-set-union-complement',
] as const;

export const TRIAL_QUESTION_LABELS: Record<string, string> = {
  'function-negative-input': 'F1',
  'set-complement-intersection': 'S1',
  'trial-function-transfer': 'F2',
  'trial-set-union-complement': 'S2',
};

export const trialGroup: PracticeGroup = {
  id: 'trial',
  title: '试用 4 题',
  english: 'TRIAL',
  description: 'F1 函数代入 · S1 集合补集 · F2 同类迁移 · S2 并集补集',
  questionIds: [...TRIAL_QUESTION_IDS],
};

export function isTrialQuestionId(questionId: string): boolean {
  return TRIAL_QUESTIONS.some((question) => question.id === questionId);
}

export function findTrialQuestion(questionId: string): Question | null {
  return TRIAL_QUESTIONS.find((question) => question.id === questionId) ?? null;
}

/** 同时覆盖主题库和试用专用题；普通题组仍只使用 knowledge.ts 中的 12 题。 */
export function findAnyQuestion(questionId: string): Question | null {
  return questions.find((question) => question.id === questionId)
    ?? findTrialQuestion(questionId);
}

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { questions } from '../data/knowledge';
import { getPracticeGroup, type PracticeGroup } from '../data/practiceGroups';
import { getQuestionRule } from '../data/practiceRules';
import { TRIAL_QUESTION_IDS } from '../data/trial';
import { diagnoseAttempt } from '../engine/attempt';
import { getProbeModel, resolveProbeReplies } from '../engine/probe';
import { summarizeSession } from '../engine/session';
import { cleanStepLine } from '../engine/stepAnalysis';
import { activeAiRequest, useAiSettings } from '../services/aiCredential';
import { fetchAiDiagnosis } from '../services/aiDiagnosis';
import { aiFallbackQuestion } from './trialSession';
import type {
  AttemptDiagnosis,
  PracticeAttempt,
  PracticeSubmission,
  ProbeReplyInput,
  SessionReport,
  VariantChoice,
  VerificationStatus,
} from '../types';

export const ACTIVE_STORAGE_KEY = 'kd:practice:v1:active';
export const HISTORY_STORAGE_KEY = 'kd:practice:v1:history';
export const HISTORY_LIMIT = 20;

export type PracticePhase = 'idle' | 'answering' | 'diagnosed' | 'verifying' | 'summary';

export interface PracticeDraft {
  questionId: string;
  finalAnswer: string;
  steps: string[];
  elapsedSeconds: number;
  diagnosis: AttemptDiagnosis | null;
  verification: VerificationStatus;
  selectedVariantOptionId: string | null;
  variantAttempts: number;
  /** 第几次提交（作答版本），从 1 起。 */
  attemptVersion: number;
  /** 每次提交的学生输入快照；第一项是首次作答。 */
  submissions: PracticeSubmission[];
  /** 学生对追问的补答原文；旧作答版本的补答保留但不再参与当前结论。 */
  probeReplies: ProbeReplyInput[];
  /** 学生是否已主动结束追问。 */
  probeEnded: boolean;
  /** 本题是否查看过提示。 */
  probeHintUsed: boolean;
  /** 变式的每一次真实选择；第一项是首次独立选择。 */
  variantChoices: VariantChoice[];
}

export interface PracticeSessionState {
  phase: PracticePhase;
  sessionId: string | null;
  groupId: string | null;
  questionIds: string[];
  currentIndex: number;
  drafts: PracticeDraft[];
  attempts: PracticeAttempt[];
  report: SessionReport | null;
  announcement: string;
}

export interface PracticeHistoryEntry {
  sessionId: string;
  groupId: string;
  completedAt: number;
  report: SessionReport;
}

export type PracticeAction =
  | { type: 'START_GROUP'; groupId: string; questionIds: string[]; sessionId: string }
  | { type: 'EDIT_ANSWER'; value: string }
  | { type: 'EDIT_STEP'; index: number; value: string }
  | { type: 'ADD_STEP'; index: number }
  | { type: 'REMOVE_STEP'; index: number }
  | { type: 'SUBMIT' }
  | { type: 'ANSWER_PROBE'; text: string }
  | { type: 'END_PROBE' }
  | { type: 'SHOW_PROBE_HINT' }
  | { type: 'OPEN_VARIANT' }
  | { type: 'SELECT_VARIANT'; optionId: string }
  | { type: 'NEXT' }
  | { type: 'SKIP' }
  | { type: 'UNANSWERED' }
  | { type: 'TICK' }
  | { type: 'REDO_WRONG'; sessionId: string }
  | { type: 'APPLY_AI'; questionId: string; finalAnswer: string; diagnosis: AttemptDiagnosis };

export const initialPracticeState: PracticeSessionState = {
  phase: 'idle',
  sessionId: null,
  groupId: null,
  questionIds: [],
  currentIndex: 0,
  drafts: [],
  attempts: [],
  report: null,
  announcement: '请选择题组开始练习。',
};

const questionIds = new Set([
  ...questions.map((question) => question.id),
  ...TRIAL_QUESTION_IDS,
]);
const phases = new Set<PracticePhase>(['idle', 'answering', 'diagnosed', 'verifying', 'summary']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createDraft(questionId: string): PracticeDraft {
  return {
    questionId,
    finalAnswer: '',
    steps: [''],
    elapsedSeconds: 0,
    diagnosis: null,
    verification: 'not-required',
    selectedVariantOptionId: null,
    variantAttempts: 0,
    attemptVersion: 0,
    submissions: [],
    probeReplies: [],
    probeEnded: false,
    probeHintUsed: false,
    variantChoices: [],
  };
}

/** 只有当前作答版本的补答参与当前结论；改稿后旧补答保留在记录里但不再生效。 */
export function activeProbeReplies(draft: PracticeDraft): ProbeReplyInput[] {
  return draft.probeReplies.filter((reply) => reply.attemptVersion === draft.attemptVersion);
}

function diagnoseDraft(draft: PracticeDraft): AttemptDiagnosis {
  return diagnoseAttempt({
    questionId: draft.questionId,
    finalAnswer: draft.finalAnswer,
    steps: draft.steps,
    probeReplies: activeProbeReplies(draft),
    probeEnded: draft.probeEnded,
    probeHintUsed: draft.probeHintUsed,
  });
}

function validQuestionList(value: unknown): value is string[] {
  return Array.isArray(value)
    && value.length > 0
    && new Set(value).size === value.length
    && value.every((id) => typeof id === 'string' && questionIds.has(id));
}

function freshSession(
  groupId: string,
  sessionId: string,
  sessionQuestionIds: string[],
): PracticeSessionState {
  return {
    phase: 'answering',
    sessionId,
    groupId,
    questionIds: [...sessionQuestionIds],
    currentIndex: 0,
    drafts: sessionQuestionIds.map(createDraft),
    attempts: [],
    report: null,
    announcement: `开始练习，第 1 题，共 ${sessionQuestionIds.length} 题。`,
  };
}

function currentDraft(state: PracticeSessionState): PracticeDraft | null {
  return state.drafts[state.currentIndex] ?? null;
}

function replaceCurrentDraft(
  state: PracticeSessionState,
  draft: PracticeDraft,
  announcement = state.announcement,
): PracticeSessionState {
  const drafts = [...state.drafts];
  drafts[state.currentIndex] = draft;
  return { ...state, drafts, announcement };
}

/** 改稿后撤销旧待答问题、诊断和变式结果；首次作答与补答原文仍留在提交记录里。 */
function clearDraftConclusion(draft: PracticeDraft): PracticeDraft {
  return {
    ...draft,
    diagnosis: null,
    verification: 'not-required',
    selectedVariantOptionId: null,
    variantAttempts: 0,
    variantChoices: [],
    probeEnded: false,
  };
}

function editDraft(state: PracticeSessionState, draft: PracticeDraft): PracticeSessionState {
  const hadConclusion = !!currentDraft(state)?.diagnosis || state.phase === 'verifying';
  return {
    ...replaceCurrentDraft(state, clearDraftConclusion(draft)),
    phase: 'answering',
    report: null,
    announcement: hadConclusion ? '作答内容已修改，原诊断、待答追问和变式结果已清除，请重新提交。' : state.announcement,
  };
}

function verificationFor(diagnosis: AttemptDiagnosis): VerificationStatus {
  const canVerify = diagnosis.status === 'diagnosed' || diagnosis.status === 'process-error';
  return canVerify && diagnosis.matchedPatternId ? 'pending' : 'not-required';
}

function toAnsweredAttempt(draft: PracticeDraft): PracticeAttempt {
  return {
    questionId: draft.questionId,
    kind: 'answered',
    finalAnswer: draft.finalAnswer,
    steps: [...draft.steps],
    elapsedSeconds: draft.elapsedSeconds,
    diagnosis: draft.diagnosis,
    verification: draft.verification,
    selectedVariantOptionId: draft.selectedVariantOptionId,
    variantAttempts: draft.variantAttempts,
    submissions: draft.submissions.map((submission) => ({ ...submission, steps: [...submission.steps] })),
    probeReplies: draft.probeReplies.map((reply) => ({ ...reply })),
    probeHintUsed: draft.probeHintUsed,
    variantChoices: draft.variantChoices.map((choice) => ({ ...choice })),
  };
}

function inactiveAttempt(draft: PracticeDraft, kind: 'skipped' | 'unanswered'): PracticeAttempt {
  return {
    questionId: draft.questionId,
    kind,
    finalAnswer: '',
    steps: [],
    elapsedSeconds: draft.elapsedSeconds,
    diagnosis: null,
    verification: 'not-required',
    selectedVariantOptionId: null,
    variantAttempts: 0,
    submissions: [],
    probeReplies: [],
    probeHintUsed: false,
    variantChoices: [],
  };
}

function advance(state: PracticeSessionState, attempt: PracticeAttempt): PracticeSessionState {
  const attempts = [...state.attempts, attempt];
  if (state.currentIndex >= state.questionIds.length - 1) {
    return {
      ...state,
      phase: 'summary',
      attempts,
      report: summarizeSession(attempts),
      announcement: '练习完成，已生成会话报告。',
    };
  }

  const currentIndex = state.currentIndex + 1;
  return {
    ...state,
    phase: 'answering',
    currentIndex,
    attempts,
    report: null,
    announcement: `第 ${currentIndex + 1} 题，共 ${state.questionIds.length} 题。`,
  };
}

export function practiceReducer(
  state: PracticeSessionState,
  action: PracticeAction,
): PracticeSessionState {
  switch (action.type) {
    case 'START_GROUP':
      if (!action.sessionId || !validQuestionList(action.questionIds)) return state;
      return freshSession(action.groupId, action.sessionId, action.questionIds);

    case 'EDIT_ANSWER': {
      const draft = currentDraft(state);
      if (!draft || state.phase === 'idle' || state.phase === 'summary') return state;
      return editDraft(state, { ...draft, finalAnswer: action.value });
    }

    case 'EDIT_STEP': {
      const draft = currentDraft(state);
      if (!draft || state.phase === 'idle' || state.phase === 'summary') return state;
      if (action.index < 0 || action.index >= draft.steps.length) return state;
      const steps = [...draft.steps];
      steps[action.index] = action.value;
      return editDraft(state, { ...draft, steps });
    }

    case 'ADD_STEP': {
      const draft = currentDraft(state);
      if (!draft || state.phase === 'idle' || state.phase === 'summary') return state;
      const steps = [...draft.steps];
      const insertAt = Math.max(0, Math.min(action.index + 1, steps.length));
      steps.splice(insertAt, 0, '');
      return editDraft(state, { ...draft, steps });
    }

    case 'REMOVE_STEP': {
      const draft = currentDraft(state);
      if (!draft || state.phase === 'idle' || state.phase === 'summary') return state;
      if (action.index < 0 || action.index >= draft.steps.length) return state;
      const steps = draft.steps.filter((_, index) => index !== action.index);
      return editDraft(state, { ...draft, steps: steps.length > 0 ? steps : [''] });
    }

    case 'SUBMIT': {
      const draft = currentDraft(state);
      if (!draft || state.phase !== 'answering' || !draft.finalAnswer.trim()) return state;
      // 同一份输入重复提交不重复计数，也不产生新的作答版本。
      const last = draft.submissions[draft.submissions.length - 1];
      const sameInput = !!last
        && last.finalAnswer === draft.finalAnswer
        && JSON.stringify(last.steps) === JSON.stringify(draft.steps);
      const attemptVersion = sameInput ? draft.attemptVersion : draft.attemptVersion + 1;
      const submissions = sameInput
        ? draft.submissions
        : [...draft.submissions, {
          attemptVersion,
          finalAnswer: draft.finalAnswer,
          steps: [...draft.steps],
        }];
      const nextDraft: PracticeDraft = {
        ...draft,
        attemptVersion,
        submissions,
        probeEnded: sameInput ? draft.probeEnded : false,
        selectedVariantOptionId: null,
        variantAttempts: 0,
        variantChoices: [],
      };
      const diagnosis = diagnoseDraft(nextDraft);
      return {
        ...replaceCurrentDraft(state, {
          ...nextDraft,
          diagnosis,
          verification: verificationFor(diagnosis),
        }),
        phase: 'diagnosed',
        announcement: diagnosis.status === 'correct'
          ? '答案正确。'
          : diagnosis.status === 'process-error'
            ? '最终答案正确，但解题过程有误。'
            : diagnosis.status === 'unknown'
              ? diagnosis.isCorrect
                ? '最终答案正确，但仍有步骤尚未核验。'
                : diagnosis.probeQuestion
                  ? '证据不足，请先回答诊断卡上的追问。'
                  : '证据不足，暂时无法准确判断错因。'
              : '已生成错因诊断，请查看证据与改正建议。',
      };
    }

    case 'ANSWER_PROBE': {
      const draft = currentDraft(state);
      if (!draft || !draft.diagnosis || state.phase !== 'diagnosed') return state;
      // 与诊断卡和 AI 兜底读取同一个 probeStageId，避免 UI 与 reducer 各算一遍。
      const stage = draft.diagnosis.probeStageId
        ? getProbeModel(draft.questionId)?.stages.find(
          (item) => item.id === draft.diagnosis?.probeStageId,
        ) ?? null
        : null;
      if (!stage) return state;
      const text = action.text.trim();
      if (!text) return state;
      // 同一问题、同一原文不重复计数。
      const duplicate = activeProbeReplies(draft).some(
        (reply) => reply.stageId === stage.id && cleanStepLine(reply.text) === cleanStepLine(text),
      );
      if (duplicate) {
        return { ...state, announcement: '这份补答已经记录过，不重复计数。' };
      }

      const probeReplies: ProbeReplyInput[] = [...draft.probeReplies, {
        questionId: draft.questionId,
        index: draft.probeReplies.length + 1,
        attemptVersion: draft.attemptVersion,
        stageId: stage.id,
        question: stage.question,
        text,
        hintUsed: draft.probeHintUsed,
      }];
      const nextDraft: PracticeDraft = { ...draft, probeReplies };
      const diagnosis = diagnoseDraft(nextDraft);
      // 错因变化后旧变式结果不再适用；错因不变时保留已做的变式记录。
      const patternChanged = diagnosis.matchedPatternId !== draft.diagnosis.matchedPatternId;
      const verdict = resolveProbeReplies(draft.questionId, activeProbeReplies(nextDraft)).at(-1)?.verdict;
      return {
        ...replaceCurrentDraft(state, {
          ...nextDraft,
          diagnosis,
          verification: verificationFor(diagnosis),
          ...(patternChanged
            ? { selectedVariantOptionId: null, variantAttempts: 0, variantChoices: [] }
            : {}),
        }),
        phase: patternChanged ? 'diagnosed' : state.phase,
        announcement: verdict === 'error'
          ? '补答已核验：已定位错因，可以用变式验证。'
          : verdict === 'correct'
            ? diagnosis.probeQuestion
              ? '本次补答算对，请继续回答下一个问题。'
              : '本次补答算对。'
            : verdict === 'declined'
              ? '已记录；证据仍不足，可以继续补写或结束追问。'
              : '已保留原话；请补写成等式，或结束追问。',
      };
    }

    case 'END_PROBE': {
      const draft = currentDraft(state);
      if (!draft || !draft.diagnosis || state.phase !== 'diagnosed') return state;
      const nextDraft: PracticeDraft = { ...draft, probeEnded: true };
      const diagnosis = diagnoseDraft(nextDraft);
      return replaceCurrentDraft(
        state,
        { ...nextDraft, diagnosis, verification: verificationFor(diagnosis) },
        '追问已结束；当前结论只依据已有证据。',
      );
    }

    case 'SHOW_PROBE_HINT': {
      const draft = currentDraft(state);
      if (!draft || !draft.diagnosis || state.phase !== 'diagnosed') return state;
      if (draft.probeHintUsed) return state;
      return replaceCurrentDraft(
        state,
        { ...draft, probeHintUsed: true },
        '已显示提示；报告会如实记录本次作答查看过提示。',
      );
    }

    case 'OPEN_VARIANT': {
      const draft = currentDraft(state);
      const canVerify = draft?.diagnosis?.status === 'diagnosed' || draft?.diagnosis?.status === 'process-error';
      if (
        !draft
        || state.phase !== 'diagnosed'
        || !canVerify
        || !draft.diagnosis?.matchedPatternId
      ) return state;
      return { ...state, phase: 'verifying', announcement: '请完成一道变式题，验证是否已纠正。' };
    }

    case 'SELECT_VARIANT': {
      const draft = currentDraft(state);
      const diagnosis = draft?.diagnosis;
      if (!draft || !diagnosis || state.phase !== 'verifying' || !diagnosis.matchedPatternId) return state;
      const pattern = getQuestionRule(draft.questionId)?.errorPatterns.find(
        (item) => item.id === diagnosis.matchedPatternId,
      );
      const option = pattern?.variant.options.find((item) => item.id === action.optionId);
      if (!pattern || !option) return state;
      const corrected = pattern.variant.correctOptionId === option.id;
      return replaceCurrentDraft(
        { ...state, phase: 'verifying' },
        {
          ...draft,
          verification: corrected ? 'corrected' : 'needs-review',
          selectedVariantOptionId: option.id,
          variantAttempts: draft.variantAttempts + 1,
          variantChoices: [...draft.variantChoices, { optionId: option.id, correct: corrected }],
        },
        corrected
          ? draft.variantAttempts === 0
            ? '本次变式首次作答即答对。'
            : `本次变式第 ${draft.variantAttempts + 1} 次尝试答对。`
          : `仍需复习：${option.explanation}`,
      );
    }

    case 'NEXT': {
      const draft = currentDraft(state);
      if (!draft || !draft.diagnosis || (state.phase !== 'diagnosed' && state.phase !== 'verifying')) return state;
      return advance(state, toAnsweredAttempt(draft));
    }

    case 'SKIP':
    case 'UNANSWERED': {
      const draft = currentDraft(state);
      if (!draft || state.phase === 'idle' || state.phase === 'summary') return state;
      return advance(
        state,
        inactiveAttempt(draft, action.type === 'SKIP' ? 'skipped' : 'unanswered'),
      );
    }

    case 'TICK': {
      const draft = currentDraft(state);
      if (!draft || state.phase !== 'answering') return state;
      return replaceCurrentDraft(state, { ...draft, elapsedSeconds: draft.elapsedSeconds + 1 });
    }

    case 'REDO_WRONG': {
      if (state.phase !== 'summary' || !state.report || !action.sessionId) return state;
      const wrongIds = state.report.attempts
        .filter((attempt) => ['diagnosed', 'process-error', 'unknown'].includes(attempt.diagnosis?.status ?? ''))
        .map((attempt) => attempt.questionId);
      if (!validQuestionList(wrongIds)) return state;
      return freshSession('redo', action.sessionId, wrongIds);
    }

    case 'APPLY_AI': {
      const draft = currentDraft(state);
      if (!draft || state.phase !== 'diagnosed') return state;
      if (draft.questionId !== action.questionId || draft.finalAnswer !== action.finalAnswer) return state;
      // 只补充规则无法判断的结论；规则已命中、已被修改、已有待答追问或补答证据时丢弃迟到的 AI 结果。
      if (!draft.diagnosis || draft.diagnosis.status !== 'unknown' || draft.diagnosis.source !== 'rules') return state;
      if (draft.diagnosis.probeStageId) return state;
      if (activeProbeReplies(draft).length > 0) return state;
      return {
        ...replaceCurrentDraft(
          state,
          { ...draft, diagnosis: action.diagnosis },
          '规则未匹配到典型错误，已补充 AI 推断，仍需自行核对。',
        ),
        phase: 'diagnosed',
      };
    }

    default:
      return state;
  }
}

function selectedOptionId(diagnosis: AttemptDiagnosis, questionId: string, value: unknown): string | null {
  const canVerify = diagnosis.status === 'diagnosed' || diagnosis.status === 'process-error';
  if (!canVerify || typeof value !== 'string' || !diagnosis.matchedPatternId) return null;
  const pattern = getQuestionRule(questionId)?.errorPatterns.find(
    (item) => item.id === diagnosis.matchedPatternId,
  );
  return pattern?.variant.options.some((option) => option.id === value) ? value : null;
}

function verificationFromSelection(
  diagnosis: AttemptDiagnosis,
  questionId: string,
  optionId: string | null,
): VerificationStatus {
  if (!optionId) return verificationFor(diagnosis);
  const pattern = getQuestionRule(questionId)?.errorPatterns.find(
    (item) => item.id === diagnosis.matchedPatternId,
  );
  if (!pattern) return 'not-required';
  return pattern.variant.correctOptionId === optionId ? 'corrected' : 'needs-review';
}

function sanitizeProbeReplies(value: unknown, questionId: string): ProbeReplyInput[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, position): ProbeReplyInput[] => {
    if (!isRecord(item) || typeof item.text !== 'string' || typeof item.stageId !== 'string') return [];
    return [{
      questionId,
      index: typeof item.index === 'number' && Number.isInteger(item.index) && item.index > 0
        ? item.index
        : position + 1,
      attemptVersion: typeof item.attemptVersion === 'number' && Number.isInteger(item.attemptVersion)
        ? item.attemptVersion
        : 0,
      stageId: item.stageId,
      question: typeof item.question === 'string' ? item.question : '',
      text: item.text,
      hintUsed: item.hintUsed === true,
    }];
  });
}

function sanitizeSubmissions(value: unknown): PracticeSubmission[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, position): PracticeSubmission[] => {
    if (!isRecord(item) || typeof item.finalAnswer !== 'string' || !Array.isArray(item.steps)) return [];
    if (!item.steps.every((step) => typeof step === 'string')) return [];
    return [{
      attemptVersion: typeof item.attemptVersion === 'number' && Number.isInteger(item.attemptVersion)
        ? item.attemptVersion
        : position + 1,
      finalAnswer: item.finalAnswer,
      steps: [...item.steps],
    }];
  });
}

function sanitizeVariantChoices(value: unknown, questionId: string, diagnosis: AttemptDiagnosis | null): VariantChoice[] {
  if (!Array.isArray(value) || !diagnosis?.matchedPatternId) return [];
  const pattern = getQuestionRule(questionId)?.errorPatterns.find(
    (item) => item.id === diagnosis.matchedPatternId,
  );
  if (!pattern) return [];
  return value.flatMap((item): VariantChoice[] => {
    if (!isRecord(item) || typeof item.optionId !== 'string') return [];
    if (!pattern.variant.options.some((option) => option.id === item.optionId)) return [];
    return [{ optionId: item.optionId, correct: pattern.variant.correctOptionId === item.optionId }];
  });
}

function sanitizeDraft(value: unknown, expectedQuestionId: string): PracticeDraft | null {
  if (!isRecord(value) || value.questionId !== expectedQuestionId) return null;
  if (typeof value.finalAnswer !== 'string' || !Array.isArray(value.steps)) return null;
  if (!value.steps.every((step) => typeof step === 'string')) return null;
  if (typeof value.elapsedSeconds !== 'number' || !Number.isFinite(value.elapsedSeconds) || value.elapsedSeconds < 0) return null;
  if (value.diagnosis !== null && !isRecord(value.diagnosis)) return null;

  // 旧记录缺少新字段时按缺省处理；结论仍由引擎按当前输入与补答重新核验。
  const submissions = sanitizeSubmissions(value.submissions);
  const probeReplies = sanitizeProbeReplies(value.probeReplies, expectedQuestionId);
  const attemptVersion = typeof value.attemptVersion === 'number' && Number.isInteger(value.attemptVersion)
    && value.attemptVersion >= 0
    ? value.attemptVersion
    : submissions[submissions.length - 1]?.attemptVersion ?? 0;
  const base: PracticeDraft = {
    questionId: expectedQuestionId,
    finalAnswer: value.finalAnswer,
    steps: [...value.steps],
    elapsedSeconds: Math.floor(value.elapsedSeconds),
    diagnosis: null,
    verification: 'not-required',
    selectedVariantOptionId: null,
    variantAttempts: 0,
    attemptVersion,
    submissions,
    probeReplies,
    probeEnded: value.probeEnded === true,
    probeHintUsed: value.probeHintUsed === true,
    variantChoices: [],
  };
  const diagnosis = value.diagnosis === null ? null : diagnoseDraft(base);
  const selected = diagnosis ? selectedOptionId(diagnosis, expectedQuestionId, value.selectedVariantOptionId) : null;
  const restoredAttempts = typeof value.variantAttempts === 'number'
    && Number.isFinite(value.variantAttempts)
    && value.variantAttempts >= 0
    ? Math.floor(value.variantAttempts)
    : selected
      ? 1
      : 0;

  return {
    ...base,
    diagnosis,
    verification: diagnosis ? verificationFromSelection(diagnosis, expectedQuestionId, selected) : 'not-required',
    selectedVariantOptionId: selected,
    variantAttempts: restoredAttempts,
    variantChoices: sanitizeVariantChoices(value.variantChoices, expectedQuestionId, diagnosis),
  };
}

function sanitizeAttempt(value: unknown): PracticeAttempt | null {
  if (!isRecord(value) || typeof value.questionId !== 'string' || !questionIds.has(value.questionId)) return null;
  if (value.kind !== 'answered' && value.kind !== 'skipped' && value.kind !== 'unanswered') return null;
  if (typeof value.elapsedSeconds !== 'number' || !Number.isFinite(value.elapsedSeconds) || value.elapsedSeconds < 0) return null;

  if (value.kind !== 'answered') {
    return {
      questionId: value.questionId,
      kind: value.kind,
      finalAnswer: '',
      steps: [],
      elapsedSeconds: Math.floor(value.elapsedSeconds),
      diagnosis: null,
      verification: 'not-required',
      selectedVariantOptionId: null,
      variantAttempts: 0,
      submissions: [],
      probeReplies: [],
      probeHintUsed: false,
      variantChoices: [],
    };
  }

  const draft = sanitizeDraft(value, value.questionId);
  if (!draft?.diagnosis) return null;
  return toAnsweredAttempt(draft);
}

export function parseActiveSession(raw: string | null): PracticeSessionState | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || typeof value.phase !== 'string' || !phases.has(value.phase as PracticePhase)) return null;
    if (value.phase === 'idle' || value.phase === 'summary' && !isRecord(value.report)) return null;
    if (typeof value.sessionId !== 'string' || !value.sessionId || typeof value.groupId !== 'string') return null;
    if (!validQuestionList(value.questionIds) || !Array.isArray(value.drafts) || value.drafts.length !== value.questionIds.length) return null;
    const sessionQuestionIds: string[] = value.questionIds;
    if (typeof value.currentIndex !== 'number' || !Number.isInteger(value.currentIndex)) return null;
    if (value.currentIndex < 0 || value.currentIndex >= sessionQuestionIds.length) return null;

    const group = getPracticeGroup(value.groupId);
    if (group && JSON.stringify(group.questionIds) !== JSON.stringify(sessionQuestionIds)) return null;
    if (!group && value.groupId !== 'redo') return null;

    const drafts = value.drafts.map((draft, index) => sanitizeDraft(draft, sessionQuestionIds[index]));
    if (drafts.some((draft) => draft === null)) return null;
    if (!Array.isArray(value.attempts)) return null;
    const attempts = value.attempts.map(sanitizeAttempt);
    if (attempts.some((attempt) => attempt === null)) return null;

    const expectedAttemptCount = value.phase === 'summary' ? sessionQuestionIds.length : value.currentIndex;
    if (attempts.length !== expectedAttemptCount) return null;
    if (!attempts.every((attempt, index) => attempt?.questionId === sessionQuestionIds[index])) return null;

    const cleanDrafts = drafts as PracticeDraft[];
    const cleanAttempts = attempts as PracticeAttempt[];
    const current = cleanDrafts[value.currentIndex];
    let phase = value.phase as PracticePhase;
    if ((phase === 'diagnosed' || phase === 'verifying') && !current.diagnosis) return null;
    if (phase === 'verifying' && (current.diagnosis?.status !== 'diagnosed' || !current.diagnosis.matchedPatternId)) {
      phase = 'diagnosed';
    }

    return {
      phase,
      sessionId: value.sessionId,
      groupId: value.groupId,
      questionIds: [...value.questionIds],
      currentIndex: value.currentIndex,
      drafts: cleanDrafts,
      attempts: cleanAttempts,
      report: phase === 'summary' ? summarizeSession(cleanAttempts) : null,
      announcement: typeof value.announcement === 'string' ? value.announcement : '已恢复上次练习。',
    };
  } catch {
    return null;
  }
}

export function parseHistory(raw: string | null): PracticeHistoryEntry[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.slice(0, HISTORY_LIMIT).flatMap((item): PracticeHistoryEntry[] => {
      if (!isRecord(item) || typeof item.sessionId !== 'string' || typeof item.groupId !== 'string') return [];
      if (typeof item.completedAt !== 'number' || !Number.isFinite(item.completedAt) || Number.isNaN(new Date(item.completedAt).getTime())) return [];
      if (!isRecord(item.report) || !Array.isArray(item.report.attempts)) return [];
      const attempts = item.report.attempts.map(sanitizeAttempt);
      if (attempts.some((attempt) => attempt === null)) return [];
      return [{
        sessionId: item.sessionId,
        groupId: item.groupId,
        completedAt: item.completedAt,
        report: summarizeSession(attempts as PracticeAttempt[]),
      }];
    });
  } catch {
    return [];
  }
}

function readStorage(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 存储不可用或已满时，练习仍保留在当前页面内。
  }
}

function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 与写入失败一样，不影响当前会话。
  }
}

function loadActiveState(): PracticeSessionState {
  return parseActiveSession(readStorage(ACTIVE_STORAGE_KEY)) ?? initialPracticeState;
}

function createSessionId(): string {
  try {
    return `${Date.now().toString(36)}-${crypto.randomUUID()}`;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

export function usePracticeSession() {
  const [state, dispatch] = useReducer(practiceReducer, undefined, loadActiveState);
  const [history, setHistory] = useState<PracticeHistoryEntry[]>(() => parseHistory(readStorage(HISTORY_STORAGE_KEY)));
  // 同一题同一答案只请求一次 AI；失败后保持规则结论，不重试、不打断作答。
  const aiRequested = useRef<Set<string>>(new Set());
  const aiSettings = useAiSettings();

  // 凭证变化后允许同一题重新尝试；Key 本身不出现在请求键或日志里。
  useEffect(() => {
    aiRequested.current.clear();
  }, [aiSettings.mode, aiSettings.enabled, aiSettings.key, aiSettings.providerId, aiSettings.textModel, aiSettings.visionModel]);

  useEffect(() => {
    if (state.phase === 'idle') {
      removeStorage(ACTIVE_STORAGE_KEY);
      return;
    }
    try {
      writeStorage(ACTIVE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // JSON 序列化失败时不阻断作答。
    }
  }, [state]);

  useEffect(() => {
    try {
      writeStorage(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // 历史写入失败不影响当前会话。
    }
  }, [history]);

  useEffect(() => {
    if (state.phase !== 'summary' || !state.report || !state.sessionId || !state.groupId) return;
    const entry: PracticeHistoryEntry = {
      sessionId: state.sessionId,
      groupId: state.groupId,
      completedAt: Date.now(),
      report: state.report,
    };
    setHistory((current) => current.some((item) => item.sessionId === entry.sessionId)
      ? current
      : [entry, ...current].slice(0, HISTORY_LIMIT));
  }, [state.groupId, state.phase, state.report, state.sessionId]);

  useEffect(() => {
    if (state.phase !== 'answering' || !state.sessionId) return;
    const timer = window.setInterval(() => dispatch({ type: 'TICK' }), 1000);
    return () => window.clearInterval(timer);
  }, [state.currentIndex, state.phase, state.sessionId]);

  const currentQuestionId = state.drafts[state.currentIndex]?.questionId ?? null;
  const currentDiagnosis = state.drafts[state.currentIndex]?.diagnosis ?? null;
  useEffect(() => {
    if (state.phase !== 'diagnosed' || !currentQuestionId || !currentDiagnosis) return;

    // 试用组四题只走本地规则；普通练习在规则未命中时保留 AI 兜底。
    const question = aiFallbackQuestion(state);
    if (!question) return;

    // 自定义模式未启用时宁可不发请求，也不回退到站点账户。
    const credential = activeAiRequest();
    if (!credential) return;

    const draft = state.drafts[state.currentIndex];
    const key = `${state.sessionId}:${state.currentIndex}:${draft.finalAnswer}`;
    if (aiRequested.current.has(key)) return;
    aiRequested.current.add(key);

    let active = true;
    fetchAiDiagnosis(question, draft.finalAnswer, draft.steps, credential).then((diagnosis) => {
      if (!active || !diagnosis) return;
      dispatch({
        type: 'APPLY_AI',
        questionId: draft.questionId,
        finalAnswer: draft.finalAnswer,
        diagnosis,
      });
    });
    return () => {
      active = false;
    };
  }, [
    aiSettings.enabled,
    aiSettings.key,
    aiSettings.mode,
    currentDiagnosis,
    currentQuestionId,
    state.currentIndex,
    state.drafts,
    state.phase,
    state.sessionId,
  ]);

  const startGroup = useCallback((group: PracticeGroup) => {
    dispatch({
      type: 'START_GROUP',
      groupId: group.id,
      questionIds: group.questionIds,
      sessionId: createSessionId(),
    });
  }, []);

  const redoWrong = useCallback(() => {
    dispatch({ type: 'REDO_WRONG', sessionId: createSessionId() });
  }, []);

  const clearHistory = useCallback(() => setHistory([]), []);

  return { state, dispatch, history, startGroup, redoWrong, clearHistory };
}

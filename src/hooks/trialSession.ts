import { questions } from '../data/knowledge';
import { trialGroup, type TrialStudentId } from '../data/trial';
import { resolveProbeReplies } from '../engine/probe';
import type { AttemptDiagnosis, ProbeReply, ProbeReplyInput, Question } from '../types';

/**
 * 试用会话的唯一模式判断：
 * URL 的 ?trial=1 决定是否在试用入口，会话所属题组决定题目是否属于试用。
 * 恢复会话、渲染题目、记录写入和 AI 兜底都从这里取值，避免普通首页恢复出
 * 一套“能答题但不记账”的试用会话。
 */

export interface TrialSessionDraftLike {
  questionId: string;
  finalAnswer: string;
  steps: string[];
  diagnosis: AttemptDiagnosis | null;
  /** 当前作答版本；旧记录可能没有。 */
  attemptVersion?: number;
  /** 本题全部补答原文；旧记录可能没有。 */
  probeReplies?: ProbeReplyInput[];
}

export interface TrialSessionLike {
  groupId: string | null;
  phase: string;
  sessionId: string | null;
  currentIndex: number;
  drafts: TrialSessionDraftLike[];
}

export type TrialRenderMode = 'normal' | 'trial' | 'handoff';

export function isTrialSession(state: Pick<TrialSessionLike, 'groupId' | 'phase'>): boolean {
  return state.groupId === trialGroup.id && state.phase !== 'idle';
}

/** handoff 表示普通首页检测到试用会话：只提示回到试用入口，不渲染答题区。 */
export function trialRenderMode(
  trialEntry: boolean,
  state: Pick<TrialSessionLike, 'groupId' | 'phase'>,
): TrialRenderMode {
  if (!isTrialSession(state)) return 'normal';
  if (trialEntry) return 'trial';
  // 已完成的试用留在报告页；普通首页恢复普通题组，不再拦截正常练习。
  if (state.phase === 'summary') return 'normal';
  return 'handoff';
}

/** 只有已诊断的试用作答才写入记录；保留学生输入的原始行序（含空行）。 */
export function trialSubmissionCandidate(
  state: TrialSessionLike,
  studentId: TrialStudentId | '',
): {
  studentId: TrialStudentId;
  sessionId: string;
  questionId: string;
  finalAnswer: string;
  steps: string[];
  diagnosis: AttemptDiagnosis;
  probes: ProbeReply[];
} | null {
  if (!studentId || !isTrialSession(state) || !state.sessionId) return null;
  if (state.phase !== 'diagnosed' && state.phase !== 'verifying') return null;
  const draft = state.drafts[state.currentIndex];
  if (!draft?.diagnosis) return null;
  // 只带上当前作答版本的补答；改稿后旧补答仍保留在本地记录，但不改写本次快照。
  const activeReplies = (draft.probeReplies ?? []).filter(
    (reply) => reply.attemptVersion === draft.attemptVersion,
  );
  return {
    studentId,
    sessionId: state.sessionId,
    questionId: draft.questionId,
    finalAnswer: draft.finalAnswer,
    steps: [...draft.steps],
    diagnosis: draft.diagnosis,
    probes: resolveProbeReplies(draft.questionId, activeReplies),
  };
}

/**
 * 规则诊断为 unknown 时是否需要 AI 兜底。
 * 试用组四题全部本地完成，包括复用了普通题库 ID 的 F1、S1；
 * 普通练习仍返回原题，保留既有 AI 补充能力。
 */
export function aiFallbackQuestion(state: TrialSessionLike): Question | null {
  if (isTrialSession(state) || state.phase !== 'diagnosed') return null;
  const draft = state.drafts[state.currentIndex];
  if (!draft?.diagnosis) return null;
  if (draft.diagnosis.status !== 'unknown' || draft.diagnosis.source !== 'rules') return null;
  // 本地已经给出可回答的追问时，先等学生补答；不把同一份作答再发给上游。
  if (draft.diagnosis.probeStageId) return null;
  // 学生已经补答过（包括主动结束追问）时也只依据本地证据，迟到的 AI 结论会被 reducer 拒绝。
  const attemptVersion = draft.attemptVersion ?? 0;
  if ((draft.probeReplies ?? []).some((reply) => reply.attemptVersion === attemptVersion)) return null;
  return questions.find((question) => question.id === draft.questionId) ?? null;
}

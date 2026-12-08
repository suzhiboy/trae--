import { TRIAL_QUESTION_LABELS, TRIAL_STUDENT_IDS, type TrialStudentId } from '../data/trial';
import type {
  AttemptDiagnosis,
  AttemptStatus,
  ProbeReply,
  ProbeVerdict,
} from '../types';

export const TRIAL_RECORDS_KEY = 'kd:trial:v1:records';
export const TRIAL_STUDENT_KEY = 'kd:trial:v1:student';
export const TRIAL_RECORDS_LIMIT = 100;

export interface TrialSubmissionSnapshot {
  at: number;
  finalAnswer: string;
  steps: string[];
  status: AttemptStatus;
  /** 0 起；null 表示没有可定位的错行（例如停在正确中间步骤的漏步）。 */
  firstWrongStepIndex: number | null;
  matchedPatternId: string | null;
}

export interface TrialVariantChoice {
  at: number;
  optionId: string;
  optionText: string;
  correct: boolean;
}

/** 追问补答与首次快照分开保存：补答改变结论，但不改写学生第一次提交的答案和草稿。 */
export interface TrialProbeSnapshot {
  at: number;
  index: number;
  stageId: string;
  question: string;
  text: string;
  hintUsed: boolean;
  verdict: ProbeVerdict;
  detail: string;
  /** 这条补答提交后的系统结论。 */
  status: AttemptStatus;
  matchedPatternId: string | null;
}

export interface TrialAnswerRecord {
  answerId: string;
  studentId: TrialStudentId;
  sessionId: string;
  questionId: string;
  questionLabel: string;
  createdAt: number;
  submissions: TrialSubmissionSnapshot[];
  /** 追问补答记录；旧数据没有这个字段时按没有补答处理。 */
  probes?: TrialProbeSnapshot[];
  variantFirstChoice: TrialVariantChoice | null;
}

export interface TrialRecordsSummary {
  answers: number;
  modifiedAnswers: number;
  variants: number;
  byStudent: Record<TrialStudentId, number>;
}

export const TRIAL_CSV_HEADERS = [
  '作答编号',
  '学生',
  '题号',
  '最终答案',
  '学生步骤（原样）',
  '系统状态',
  '系统首错行',
  '老师首错行',
  '是否一致',
  '老师判定整题正确',
  '系统是否误报',
  '变式首次选择',
  '首次独立答对',
  '提交轮次',
] as const;

const statuses = new Set<AttemptStatus>(['correct', 'diagnosed', 'process-error', 'unknown']);
const studentIds = new Set<string>(TRIAL_STUDENT_IDS);

export function isTrialStudentId(value: string): value is TrialStudentId {
  return studentIds.has(value);
}

export function nextAnswerId(records: TrialAnswerRecord[]): string {
  const max = records.reduce((current, record) => {
    const match = /^A(\d+)$/.exec(record.answerId);
    return match ? Math.max(current, Number(match[1])) : current;
  }, 0);
  return `A${String(max + 1).padStart(2, '0')}`;
}

function snapshotFromDiagnosis(
  finalAnswer: string,
  steps: string[],
  diagnosis: AttemptDiagnosis,
  at: number,
): TrialSubmissionSnapshot {
  return {
    at,
    finalAnswer,
    // 保留原始行序与空行：CSV 的行号必须和页面、firstWrongStepIndex 使用同一套编号。
    steps: [...steps],
    status: diagnosis.status,
    firstWrongStepIndex: diagnosis.firstWrongStepIndex,
    matchedPatternId: diagnosis.matchedPatternId,
  };
}

function sameInput(left: TrialSubmissionSnapshot, right: TrialSubmissionSnapshot): boolean {
  return left.finalAnswer === right.finalAnswer
    && JSON.stringify(left.steps) === JSON.stringify(right.steps);
}

function sameSnapshot(left: TrialSubmissionSnapshot, right: TrialSubmissionSnapshot): boolean {
  return sameInput(left, right)
    && left.status === right.status
    && left.firstWrongStepIndex === right.firstWrongStepIndex
    && left.matchedPatternId === right.matchedPatternId;
}

function probeKey(probe: { index: number; stageId: string; text: string }): string {
  return `${probe.index}|${probe.stageId}|${probe.text}`;
}

/**
 * 追加新的补答快照；已记录的补答不重复写入。
 * 最后一条补答的结论跟随当前诊断更新（例如学生结束追问），更早的补答保留当时的结论。
 */
function mergeProbes(
  existing: TrialProbeSnapshot[] | undefined,
  incoming: ProbeReply[] | undefined,
  diagnosis: AttemptDiagnosis,
  at: number,
): TrialProbeSnapshot[] | undefined {
  const current = existing ? [...existing] : [];
  if (!incoming || incoming.length === 0) return existing;

  const known = new Set(current.map(probeKey));
  for (const reply of incoming) {
    if (known.has(probeKey(reply))) continue;
    known.add(probeKey(reply));
    current.push({
      at,
      index: reply.index,
      stageId: reply.stageId,
      question: reply.question,
      text: reply.text,
      hintUsed: reply.hintUsed,
      verdict: reply.verdict,
      detail: reply.detail,
      status: diagnosis.status,
      matchedPatternId: diagnosis.matchedPatternId,
    });
  }

  const lastIncoming = incoming[incoming.length - 1];
  const last = current[current.length - 1];
  if (last && probeKey(last) === probeKey(lastIncoming)) {
    current[current.length - 1] = {
      ...last,
      status: diagnosis.status,
      matchedPatternId: diagnosis.matchedPatternId,
    };
  }
  return current;
}

/** 首次提交分配 A01 编号；同一题再次提交追加为修改记录，不改编号。 */
export function recordTrialSubmission(
  records: TrialAnswerRecord[],
  input: {
    studentId: TrialStudentId;
    sessionId: string;
    questionId: string;
    finalAnswer: string;
    steps: string[];
    diagnosis: AttemptDiagnosis;
    /** 当前作答版本下已核验的补答；补答只追加到 probes，不改写首次快照。 */
    probes?: ProbeReply[];
    at?: number;
  },
): { records: TrialAnswerRecord[]; record: TrialAnswerRecord } {
  const at = input.at ?? Date.now();
  const snapshot = snapshotFromDiagnosis(input.finalAnswer, input.steps, input.diagnosis, at);
  const existing = records.find(
    (record) => record.sessionId === input.sessionId && record.questionId === input.questionId,
  );

  if (existing) {
    const probes = mergeProbes(existing.probes, input.probes, input.diagnosis, at);
    const probesChanged = probes !== existing.probes;
    const last = existing.submissions[existing.submissions.length - 1];

    if (last && sameSnapshot(last, snapshot)) {
      if (!probesChanged) return { records, record: existing };
      const updated: TrialAnswerRecord = { ...existing, probes };
      return {
        records: records.map((record) => (record === existing ? updated : record)),
        record: updated,
      };
    }

    // 同一份学生输入先得到规则结论、后又补充 AI 推断时，更新这次提交的系统结果，
    // 不把它误记为“学生修改后重新提交”。
    if (last && sameInput(last, snapshot)) {
      // 补答带来的新结论只写入 probes，首次快照保持提交时的答案、草稿与状态。
      if (input.probes && input.probes.length > 0) {
        const updated: TrialAnswerRecord = { ...existing, probes };
        return {
          records: records.map((record) => (record === existing ? updated : record)),
          record: updated,
        };
      }
      const updated: TrialAnswerRecord = {
        ...existing,
        probes,
        submissions: [...existing.submissions.slice(0, -1), snapshot],
      };
      return {
        records: records.map((record) => (record === existing ? updated : record)),
        record: updated,
      };
    }

    const updated: TrialAnswerRecord = {
      ...existing,
      probes,
      submissions: [...existing.submissions, snapshot],
    };
    return {
      records: records.map((record) => (record === existing ? updated : record)),
      record: updated,
    };
  }

  const record: TrialAnswerRecord = {
    answerId: nextAnswerId(records),
    studentId: input.studentId,
    sessionId: input.sessionId,
    questionId: input.questionId,
    questionLabel: TRIAL_QUESTION_LABELS[input.questionId] ?? input.questionId,
    createdAt: at,
    submissions: [snapshot],
    probes: mergeProbes([], input.probes, input.diagnosis, at) ?? [],
    variantFirstChoice: null,
  };
  return { records: [...records, record], record };
}

/** 只记录第一次选择；重试后的选择仍由正式练习界面自行展示。 */
export function recordTrialVariantFirstChoice(
  records: TrialAnswerRecord[],
  input: {
    sessionId: string;
    questionId: string;
    optionId: string;
    optionText: string;
    correct: boolean;
    at?: number;
  },
): TrialAnswerRecord[] {
  const existing = records.find(
    (record) => record.sessionId === input.sessionId && record.questionId === input.questionId,
  );
  if (!existing || existing.variantFirstChoice) return records;
  return records.map((record) => record === existing
    ? {
      ...record,
      variantFirstChoice: {
        at: input.at ?? Date.now(),
        optionId: input.optionId,
        optionText: input.optionText,
        correct: input.correct,
      },
    }
    : record);
}

function formatLine(index: number | null): string {
  return index === null ? '—' : String(index + 1);
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function submissionRound(index: number): string {
  return index === 0 ? '首次' : `修改${index}`;
}

/** 前 13 列为试用方案 4.2 的字段，最后一列「提交轮次」用于区分首次与修改。 */
export function toTrialCsv(records: TrialAnswerRecord[]): string {
  const lines = [TRIAL_CSV_HEADERS.join(',')];
  for (const record of records) {
    record.submissions.forEach((submission, index) => {
      const first = index === 0;
      const variant = record.variantFirstChoice;
      const cells = [
        record.answerId,
        record.studentId,
        record.questionLabel,
        submission.finalAnswer,
        submission.steps.join('\n'),
        submission.status,
        formatLine(submission.firstWrongStepIndex),
        '',
        '',
        '',
        '',
        first && variant ? `${variant.optionId.toUpperCase()} ${variant.optionText}` : '',
        first && variant ? (variant.correct ? '是' : '否') : '',
        submissionRound(index),
      ];
      lines.push(cells.map(escapeCsv).join(','));
    });
    // 补答单独成行：首次快照保持提交时的答案、草稿和状态，补答原句与结论另外可见。
    (record.probes ?? []).forEach((probe) => {
      const cells = [
        record.answerId,
        record.studentId,
        record.questionLabel,
        '',
        probe.text,
        probe.status,
        formatLine(null),
        '',
        '',
        '',
        '',
        '',
        '',
        `补答${probe.index}`,
      ];
      lines.push(cells.map(escapeCsv).join(','));
    });
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function summarizeTrialRecords(records: TrialAnswerRecord[]): TrialRecordsSummary {
  const byStudent = Object.fromEntries(
    TRIAL_STUDENT_IDS.map((studentId) => [studentId, 0]),
  ) as Record<TrialStudentId, number>;
  for (const record of records) {
    byStudent[record.studentId] += 1;
  }
  return {
    answers: records.length,
    modifiedAnswers: records.filter((record) => record.submissions.length > 1).length,
    variants: records.filter((record) => record.variantFirstChoice !== null).length,
    byStudent,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function sanitizeSubmission(value: unknown): TrialSubmissionSnapshot | null {
  if (!isRecord(value)) return null;
  if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  if (typeof value.finalAnswer !== 'string') return null;
  if (typeof value.status !== 'string' || !statuses.has(value.status as AttemptStatus)) return null;
  const firstWrongStepIndex = value.firstWrongStepIndex === null
    ? null
    : typeof value.firstWrongStepIndex === 'number' && Number.isInteger(value.firstWrongStepIndex)
      ? value.firstWrongStepIndex
      : null;
  return {
    at: value.at,
    finalAnswer: value.finalAnswer,
    steps: stringList(value.steps),
    status: value.status as AttemptStatus,
    firstWrongStepIndex,
    matchedPatternId: optionalText(value.matchedPatternId),
  };
}

const probeVerdicts = new Set<ProbeVerdict>(['correct', 'error', 'unclear', 'declined']);

function sanitizeProbe(value: unknown): TrialProbeSnapshot | null {
  if (!isRecord(value)) return null;
  if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  const index = typeof value.index === 'number' && Number.isInteger(value.index) && value.index > 0
    ? value.index
    : null;
  const stageId = optionalText(value.stageId);
  const text = optionalText(value.text);
  if (index === null || !stageId || !text) return null;
  if (typeof value.verdict !== 'string' || !probeVerdicts.has(value.verdict as ProbeVerdict)) return null;
  if (typeof value.status !== 'string' || !statuses.has(value.status as AttemptStatus)) return null;
  return {
    at: value.at,
    index,
    stageId,
    question: optionalText(value.question) ?? '',
    text,
    hintUsed: value.hintUsed === true,
    verdict: value.verdict as ProbeVerdict,
    detail: optionalText(value.detail) ?? '',
    status: value.status as AttemptStatus,
    matchedPatternId: optionalText(value.matchedPatternId),
  };
}

function sanitizeVariant(value: unknown): TrialVariantChoice | null {
  if (!isRecord(value)) return null;
  if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  const optionId = optionalText(value.optionId);
  const optionText = optionalText(value.optionText);
  if (!optionId || !optionText || typeof value.correct !== 'boolean') return null;
  return { at: value.at, optionId, optionText, correct: value.correct };
}

function sanitizeRecord(value: unknown): TrialAnswerRecord | null {
  if (!isRecord(value)) return null;
  const answerId = optionalText(value.answerId);
  const studentId = typeof value.studentId === 'string' && isTrialStudentId(value.studentId)
    ? value.studentId
    : null;
  const sessionId = optionalText(value.sessionId);
  const questionId = optionalText(value.questionId);
  if (!answerId || !studentId || !sessionId || !questionId) return null;
  if (typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)) return null;
  if (!Array.isArray(value.submissions)) return null;
  const submissions = value.submissions
    .map(sanitizeSubmission)
    .filter((submission): submission is TrialSubmissionSnapshot => submission !== null);
  if (submissions.length === 0) return null;
  const probes = Array.isArray(value.probes)
    ? value.probes
      .map(sanitizeProbe)
      .filter((probe): probe is TrialProbeSnapshot => probe !== null)
    : [];
  return {
    answerId,
    studentId,
    sessionId,
    questionId,
    questionLabel: TRIAL_QUESTION_LABELS[questionId] ?? questionId,
    createdAt: value.createdAt,
    submissions,
    probes,
    variantFirstChoice: sanitizeVariant(value.variantFirstChoice),
  };
}

export function loadTrialRecords(): TrialAnswerRecord[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(TRIAL_RECORDS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, TRIAL_RECORDS_LIMIT)
      .map(sanitizeRecord)
      .filter((record): record is TrialAnswerRecord => record !== null);
  } catch {
    return [];
  }
}

export function saveTrialRecords(records: TrialAnswerRecord[]): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(TRIAL_RECORDS_KEY, JSON.stringify(records.slice(0, TRIAL_RECORDS_LIMIT)));
  } catch {
    // 存储不可用或已满时，记录仍保留在当前页面内。
  }
}

export function loadTrialStudent(): TrialStudentId | '' {
  try {
    if (typeof window === 'undefined') return '';
    const value = window.localStorage.getItem(TRIAL_STUDENT_KEY) ?? '';
    return isTrialStudentId(value) ? value : '';
  } catch {
    return '';
  }
}

export function saveTrialStudent(value: TrialStudentId | ''): void {
  try {
    if (typeof window === 'undefined') return;
    if (value) window.localStorage.setItem(TRIAL_STUDENT_KEY, value);
    else window.localStorage.removeItem(TRIAL_STUDENT_KEY);
  } catch {
    // 编号只用于本机记录，不阻断试用。
  }
}

export function clearTrialRecords(): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.removeItem(TRIAL_RECORDS_KEY);
  } catch {
    // 清空失败时保留当前页面内状态，由调用方提示。
  }
}

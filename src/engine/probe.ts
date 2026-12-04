import { getQuestionRule } from '../data/practiceRules';
import type {
  ProbeModel,
  ProbeReply,
  ProbeReplyInput,
  ProbeStage,
  ProbeVerdict,
} from '../types';
import { formatNumber, isClose } from './calcVerifiers';
import { cleanStepLine, evaluateExpression } from './stepAnalysis';

/**
 * 追问补答的本地核验。
 * 每轮只处理学生实际写出的那一步：能复算的判对错，不能复算的保留原话并说明还缺什么。
 * 这里不产生“已确认”的薄弱点，除非补答本身能被独立复算。
 */

const DECLINE_WORDS = /(不确定|不会|不知道|不清楚|忘了|想不出|没思路|暂时不会)/;

export interface ProbeVerdictResult {
  verdict: ProbeVerdict;
  detail: string;
  matchedPatternId: string | null;
}

export interface ProbeFlow {
  /** 按提交顺序核验后的补答。 */
  replies: ProbeReply[];
  /** 当前待答的问题；null 表示没有待答问题。 */
  pending: ProbeStage | null;
  /** 第一条有独立复算证据出错的补答。 */
  errorReply: ProbeReply | null;
  /** 所有阶段都算对、追问已走完。 */
  allCorrect: boolean;
  /** 最后一条算对的补答。 */
  lastCorrect: ProbeReply | null;
}

export function getProbeModel(questionId: string): ProbeModel | null {
  return getQuestionRule(questionId)?.probeModel ?? null;
}

function signed(value: number): string {
  return value > 0 ? `+${formatNumber(value)}` : formatNumber(value);
}

function segmentsOf(line: string): string[] {
  return line.split('=').filter((segment) => segment.length > 0);
}

function unclear(detail: string): ProbeVerdictResult {
  return { verdict: 'unclear', detail, matchedPatternId: null };
}

/** 只核验这一轮问的那一步；其它内容一律保留原话并说明还缺什么。 */
export function verifyProbeReply(stage: ProbeStage, raw: string): ProbeVerdictResult {
  const text = String(raw ?? '').trim();
  if (!text) {
    return unclear('还没有写下内容；可以写算式、短答，或选择“暂时不会”。');
  }
  if (DECLINE_WORDS.test(text)) {
    return {
      verdict: 'declined',
      detail: '已记录你的原话。仅凭这句话不能确认任何错因；可以继续补写，也可以结束追问。',
      matchedPatternId: null,
    };
  }

  const line = cleanStepLine(text);
  const segments = line ? segmentsOf(line) : [];
  if (segments.length === 0) {
    return unclear(`已保留你的原话「${text}」，但它无法被独立复算。请把这一步写成“左边=右边”的算式，或结束追问。`);
  }

  const values = segments.map((segment) => evaluateExpression(segment));
  if (values.some((value) => value === null)) {
    return unclear(`已保留你的原话「${text}」，但它无法被独立复算。请把这一步写成“左边=右边”的算式，或结束追问。`);
  }

  const numbers = values as number[];
  const claimed = numbers[numbers.length - 1];

  if (stage.kind === 'sum' && numbers.length < 2) {
    return unclear(`已保留你的原话「${text}」。这一轮需要同时写出相加的几个数和结果，请写成“左边=右边”的等式。`);
  }

  if (isClose(claimed, stage.expected)) {
    return {
      verdict: 'correct',
      detail: stage.kind === 'product'
        ? `本次这一项算对：${stage.expression}=${signed(stage.expected)}。`
        : `本次求和算对：${stage.expression}=${formatNumber(stage.expected)}。`,
      matchedPatternId: null,
    };
  }

  if (stage.kind === 'product' && isClose(claimed, -stage.expected)) {
    return {
      verdict: 'error',
      detail: `${stage.expression} 应为 ${signed(stage.expected)}，你写的是 ${formatNumber(claimed)}。`,
      matchedPatternId: stage.wrongPatternId,
    };
  }

  if (stage.kind === 'sum' && isClose(numbers[0], stage.expected)) {
    return {
      verdict: 'error',
      detail: `相加的数是 ${stage.expression}，其和应为 ${formatNumber(stage.expected)}，你写的是 ${formatNumber(claimed)}。`,
      matchedPatternId: stage.wrongPatternId,
    };
  }

  return unclear(
    stage.kind === 'product'
      ? `已保留你的原话「${text}」。这一轮只问 ${stage.expression} 这一项，请只写这一项的算式或结果。`
      : `已保留你的原话「${text}」。相加的数与结果都需要写全，请写成“${stage.expression}=结果”的等式。`,
  );
}

/** 逐条重新核验；不信任外部传入的判定，结构不合格的补答不参与结论。 */
export function resolveProbeReplies(questionId: string, inputs: ProbeReplyInput[]): ProbeReply[] {
  const model = getProbeModel(questionId);
  if (!model) return [];

  return inputs.flatMap((input, position): ProbeReply[] => {
    if (!input || typeof input.text !== 'string') return [];
    const stage = model.stages.find((item) => item.id === input.stageId);
    const index = Number.isInteger(input.index) && input.index > 0 ? input.index : position + 1;
    if (!stage) {
      return [{
        questionId,
        index,
        attemptVersion: Number.isInteger(input.attemptVersion) ? input.attemptVersion : 0,
        stageId: String(input.stageId ?? ''),
        question: typeof input.question === 'string' ? input.question : '',
        text: input.text,
        hintUsed: input.hintUsed === true,
        verdict: 'unclear',
        detail: '这条补答对应的问题已失效，未参与本次结论。',
        matchedPatternId: null,
      }];
    }
    return [{
      questionId,
      index,
      attemptVersion: Number.isInteger(input.attemptVersion) ? input.attemptVersion : 0,
      stageId: stage.id,
      question: stage.question,
      text: input.text,
      hintUsed: input.hintUsed === true,
      ...verifyProbeReply(stage, input.text),
    }];
  });
}

/**
 * 按提交顺序推进追问：算对进入下一轮，有证据出错即定位错因，
 * 看不懂或“暂时不会”停在同一问题，等待继续补写或结束。
 */
export function runProbeFlow(
  questionId: string,
  inputs: ProbeReplyInput[],
  ended = false,
): ProbeFlow {
  const model = getProbeModel(questionId);
  const replies = resolveProbeReplies(questionId, inputs);
  const flow: ProbeFlow = {
    replies,
    pending: null,
    errorReply: null,
    allCorrect: false,
    lastCorrect: null,
  };
  if (!model || model.stages.length === 0) return flow;

  let stage: ProbeStage | null = model.stages[0];
  for (const reply of replies) {
    if (!stage || reply.stageId !== stage.id) continue;
    if (reply.verdict === 'error') {
      flow.errorReply = reply;
      stage = null;
      break;
    }
    if (reply.verdict !== 'correct') continue;
    flow.lastCorrect = reply;
    const current: ProbeStage = stage;
    const next: ProbeStage | null = current.nextStageId
      ? model.stages.find((item) => item.id === current.nextStageId) ?? null
      : null;
    if (!next) {
      flow.allCorrect = true;
      stage = null;
      break;
    }
    stage = next;
  }

  flow.pending = ended ? null : stage;
  return flow;
}

/** 当前待答的问题；学生已结束追问时返回 null。 */
export function pendingProbeStage(
  questionId: string,
  inputs: ProbeReplyInput[],
  ended = false,
): ProbeStage | null {
  return runProbeFlow(questionId, inputs, ended).pending;
}

/** 追问只用于证据不足且最终答案不成立的作答；已经定位或已判对时不追问。 */
export function canStartProbe(questionId: string, status: string, isCorrect: boolean): boolean {
  return status === 'unknown' && !isCorrect && getProbeModel(questionId) !== null;
}

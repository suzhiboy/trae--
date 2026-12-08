import { getQuestionRule } from '../data/practiceRules';
import type {
  ProbeModel,
  ProbeReply,
  ProbeReplyInput,
  ProbeStage,
  ProbeVerdict,
} from '../types';
import { formatNumber, isClose } from './calcVerifiers';
import { cleanStepLine, evaluateExpression, parseSumTerms } from './stepAnalysis';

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

function unclear(detail: string): ProbeVerdictResult {
  return { verdict: 'unclear', detail, matchedPatternId: null };
}

/** 把等式按等号拆成非空段；空段会让整条链无法复算。 */
function segmentsOf(line: string): string[] {
  return line.split('=').filter((segment) => segment.length > 0);
}

function splitTopLevelProduct(expression: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let index = 0; index < expression.length; index += 1) {
    const char = expression[index];
    if (char === '(') {
      depth += 1;
      continue;
    }
    if (char === ')') {
      depth -= 1;
      continue;
    }
    if (depth !== 0 || char !== '*' || index === 0) continue;
    const previous = expression[index - 1];
    if (previous === '*' || previous === '/' || previous === '^' || previous === '(') continue;
    parts.push(expression.slice(start, index));
    start = index + 1;
  }
  parts.push(expression.slice(start));
  return parts.filter(Boolean);
}

function productOperands(expression: string): number[] | null {
  const factors = splitTopLevelProduct(cleanStepLine(expression));
  if (factors.length < 2) return null;
  const values = factors.map((factor) => evaluateExpression(factor));
  if (values.some((value) => value === null)) return null;
  return values as number[];
}

function sumOperands(expression: string): number[] | null {
  const values = parseSumTerms(cleanStepLine(expression));
  return values && values.length >= 2 ? values : null;
}

/** 只比较“这一轮问的数值组合”，允许 3+2+1 这类等价顺序，不把另一组数当成同一项。 */
function sameValueSet(left: number[], right: number[]): boolean {
  if (left.length !== right.length) return false;
  const used = new Array(right.length).fill(false);
  return left.every((value) => {
    const index = right.findIndex((candidate, position) => !used[position] && isClose(value, candidate));
    if (index === -1) return false;
    used[index] = true;
    return true;
  });
}

/** 等式左边的算式是否确实在回答这一轮的问题。 */
function expressionCorresponds(stage: ProbeStage, expression: string): boolean {
  const expected = stage.kind === 'sum'
    ? sumOperands(stage.expression)
    : productOperands(stage.expression);
  const actual = stage.kind === 'sum'
    ? sumOperands(expression)
    : productOperands(expression);
  if (!expected || !actual) return false;
  return sameValueSet(actual, expected);
}

function correctResult(stage: ProbeStage, text: string): ProbeVerdictResult {
  return {
    verdict: 'correct',
    detail: stage.kind === 'product'
      ? `本次这一项算对：你写的「${text}」得到 ${signed(stage.expected)}。`
      : `本次求和算对：你写的「${text}」得到 ${formatNumber(stage.expected)}。`,
    matchedPatternId: null,
  };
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
  if (!line) {
    return unclear(`已保留你的原话「${text}」，但它无法被独立复算。请把这一步写成“左边=右边”的算式，或结束追问。`);
  }

  const segments = segmentsOf(line);
  const values = segments.map((segment) => evaluateExpression(segment));
  if (segments.length === 0 || values.some((value) => value === null)) {
    return unclear(`已保留你的原话「${text}」，但它无法被独立复算。请把这一步写成“左边=右边”的算式，或结束追问。`);
  }
  const numbers = values as number[];

  // 短答：学生只写一个数（或一个可计算的整体），单独按数值核对，不要求等式。
  if (!line.includes('=')) {
    const value = numbers[0];
    if (stage.kind === 'sum') {
      return unclear(`已保留你的原话「${text}」。这一轮需要同时写出相加的几个数和结果，请写成“左边=右边”的等式。`);
    }
    if (isClose(value, stage.expected)) return correctResult(stage, text);
    if (isClose(value, -stage.expected)) {
      return {
        verdict: 'error',
        detail: `你写的「${text}」把这一项算成了 ${formatNumber(value)}；应为 ${signed(stage.expected)}。`,
        matchedPatternId: stage.wrongPatternId,
      };
    }
    return unclear(`已保留你的原话「${text}」。这一轮只问 ${stage.expression} 这一项；请写出这一项的算式或结果。`);
  }

  if (segments.length < 2) {
    return unclear(`已保留你的原话「${text}」。等号两边都需要能独立复算，请写成完整的“左边=右边”。`);
  }

  // 完整算式：先确认等号左边确实是所问的这一项，再逐段复算等式链。
  const expression = segments[0];
  const claimed = numbers[numbers.length - 1];
  const chainConsistent = numbers.every((value) => isClose(value, numbers[0]));

  if (!expressionCorresponds(stage, expression)) {
    return unclear(
      stage.kind === 'product'
        ? `已保留你的原话「${text}」。这一轮只核对 ${stage.expression} 这一项；你写的算式不是同一项，不能据此判断这一轮。`
        : `已保留你的原话「${text}」。这一轮核对的是 ${stage.expression} 这组数；你写的相加的数与它们不同，不能据此判断原题的加法。`,
    );
  }

  if (!chainConsistent) {
    if (segments.length === 2) {
      // 单条等式不成立：学生的结论是等号右边那个数。
      if (stage.kind === 'sum') {
        return {
          verdict: 'error',
          detail: `你写的「${text}」不成立：这组数的和应为 ${formatNumber(stage.expected)}，你写的是 ${formatNumber(claimed)}。`,
          matchedPatternId: stage.wrongPatternId,
        };
      }
      if (isClose(claimed, -stage.expected)) {
        return {
          verdict: 'error',
          detail: `你写的「${text}」不成立：${stage.expression} 应为 ${signed(stage.expected)}，你把结果写成了 ${formatNumber(claimed)}。`,
          matchedPatternId: stage.wrongPatternId,
        };
      }
      return unclear(`已保留你的原话「${text}」。这一项的正确结果不是 ${formatNumber(claimed)}；请重新核对乘号两边和符号，再写一条等式。`);
    }
    return unclear(`已保留你的原话「${text}」。这条等式链中间的数值并不相等，无法据此判断这一轮的运算；请只保留一条能逐段成立的等式。`);
  }

  if (isClose(claimed, stage.expected)) return correctResult(stage, text);

  if (stage.kind === 'sum') {
    return {
      verdict: 'error',
      detail: `你写的「${text}」不成立：这组数的和应为 ${formatNumber(stage.expected)}，你写的是 ${formatNumber(claimed)}。`,
      matchedPatternId: stage.wrongPatternId,
    };
  }

  if (isClose(claimed, -stage.expected)) {
    return {
      verdict: 'error',
      detail: `你写的「${text}」把这一项算成了 ${formatNumber(claimed)}；应为 ${signed(stage.expected)}。`,
      matchedPatternId: stage.wrongPatternId,
    };
  }

  return unclear(`已保留你的原话「${text}」。这一项的正确结果不是 ${formatNumber(claimed)}；请重新核对乘号两边和符号，再写一条等式。`);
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

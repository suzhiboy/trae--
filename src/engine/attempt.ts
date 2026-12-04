import { getQuestionRule } from '../data/practiceRules';
import type {
  AttemptDiagnosis,
  DiagnoseAttemptInput,
  ErrorPattern,
  QuestionRule,
} from '../types';
import { buildLearningPath, diagnose } from './diagnose';
import { normalizeAnswer } from './normalize';
import { canStartProbe, runProbeFlow } from './probe';
import { analyzeSetSteps, type SetStepIssue } from './setSteps';
import { analyzeFunctionSteps } from './stepAnalysis';

interface PatternDiagnosisOptions {
  firstWrongStepIndex?: number | null;
  focusStepIndex?: number | null;
  stepQuote?: string | null;
  stepDetail?: string | null;
  processNote?: string | null;
}

function patternDiagnosis(
  pattern: ErrorPattern,
  status: 'diagnosed' | 'process-error',
  options: PatternDiagnosisOptions = {},
): AttemptDiagnosis {
  const {
    firstWrongStepIndex = null,
    focusStepIndex = null,
    stepQuote = null,
    stepDetail = null,
    processNote = null,
  } = options;
  const fromSteps = focusStepIndex !== null;
  const stepText = stepDetail ?? pattern.stepEvidence ?? pattern.evidence;
  const evidence = fromSteps
    ? firstWrongStepIndex !== null
      ? `第 ${firstWrongStepIndex + 1} 步与错误特征吻合。${stepText}`
      : stepText
    : `${pattern.evidence}仅凭最终答案推断，需补充过程确认。`;

  const weakNodeIds = [pattern.weakNodeId];
  return {
    isCorrect: false,
    status,
    source: 'rules',
    reason: status === 'process-error' ? `结果正确，但${pattern.reason}` : pattern.reason,
    evidence,
    weakNodeIds,
    learningPathIds: buildLearningPath(weakNodeIds),
    steps: [...pattern.steps],
    confidence: fromSteps ? 'high' : 'medium',
    firstWrongStepIndex,
    focusStepIndex,
    stepQuote,
    matchedPatternId: pattern.id,
    correctedStep: pattern.correction,
    alternativePatternIds: [],
    probe: pattern.probe ?? null,
    processNote,
  };
}

function correctDiagnosis(rule: QuestionRule): AttemptDiagnosis {
  return {
    isCorrect: true,
    status: 'correct',
    source: 'rules',
    reason: '答案正确，暂未发现本题相关薄弱点',
    evidence: rule.correctEvidence,
    weakNodeIds: [],
    learningPathIds: [],
    steps: [
      '保留本次解题过程，作为同类题的复习样例。',
      '改变题目中的一个数字再做一遍，检查方法是否稳定。',
      '继续用逆运算或代回验算，本题不需要生成薄弱知识点。',
    ],
    confidence: 'high',
    firstWrongStepIndex: null,
    focusStepIndex: null,
    stepQuote: null,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: [],
    probe: null,
    processNote: null,
  };
}

function stepShowsCorrectResult(step: string, rule: QuestionRule): boolean {
  const normalized = normalizeAnswer(step);
  const rightHandSide = normalized.includes('=')
    ? normalized.slice(normalized.lastIndexOf('=') + 1)
    : normalized;
  return rule.correctAnswers.some((answer) => answer.length > 0 && rightHandSide === answer);
}

function answerPatternsFor(rule: QuestionRule, normalizedAnswer: string): ErrorPattern[] {
  return rule.errorPatterns.filter((pattern) => pattern.answers.includes(normalizedAnswer));
}

function ambiguousAnswerDiagnosis(
  rule: QuestionRule,
  finalAnswer: string,
  patterns: ErrorPattern[],
  quote: string | null,
  quoteIndex: number | null,
): AttemptDiagnosis {
  const probes = patterns.map((pattern) => pattern.probe).filter((probe): probe is string => !!probe);
  const probe = probes.join(' 或 ') || '你能补写一行代入式或等式吗？';
  return {
    isCorrect: false,
    status: 'unknown',
    source: 'rules',
    reason: '同一个错答至少对应两种可能原因',
    evidence: `只凭最终答案「${finalAnswer}」无法区分：${patterns.map((pattern) => pattern.reason).join('；')}。${quote && quoteIndex !== null ? `第 ${quoteIndex + 1} 步「${quote}」只能确认这个等式不成立，尚不能确定是哪一种原因。` : '请补充一行代入式或计算等式，再提交一次。'}`,
    weakNodeIds: [],
    learningPathIds: [],
    steps: [
      '先不把当前结论当作已确认的知识漏洞。',
      '补写一行代入式，再补一行“左边=右边”的计算等式。',
      `先回答：${probe}`,
    ],
    confidence: 'low',
    firstWrongStepIndex: quoteIndex,
    focusStepIndex: quoteIndex,
    stepQuote: quote,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: patterns.map((pattern) => pattern.id),
    probe,
    processNote: null,
  };
}

function unknownStepDiagnosis(
  rule: QuestionRule,
  finalAnswer: string,
  quote: string,
  quoteIndex: number,
): AttemptDiagnosis {
  return {
    isCorrect: false,
    status: 'unknown',
    source: 'rules',
    reason: '这一步暂时无法可靠解释',
    evidence: `已保留你的原句「${quote}」，但当前规则无法仅凭这句话判断它错在哪。请补写一行可计算的等式，或回答下面的追问。`,
    weakNodeIds: [],
    learningPathIds: [],
    steps: [
      '不把这段自然语言改写成系统猜测的结论。',
      '把这一步写成“左边=右边”的算式，再提交一次。',
      '如果无法写成等式，先回答下面的追问，让老师进一步核对。',
    ],
    confidence: 'low',
    firstWrongStepIndex: null,
    focusStepIndex: null,
    stepQuote: quote,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: [],
    probe: '你能把这一步改写成“左边=右边”的等式吗？',
    processNote: null,
  };
}

function processMismatchDiagnosis(quote: string, index: number): AttemptDiagnosis {
  return {
    isCorrect: false,
    status: 'process-error',
    source: 'rules',
    reason: '结果正确，但这一步与正确答案不一致',
    evidence: `第 ${index + 1} 步「${quote}」不成立；最终答案虽然正确，仍建议检查这一步。`,
    weakNodeIds: [],
    learningPathIds: [],
    steps: [
      '保留已经正确的最终结果。',
      '单独核对被标记的这一行，重新代入或计算一次。',
      '再写一行等式，让这一步也能被验证。',
    ],
    confidence: 'medium',
    firstWrongStepIndex: index,
    focusStepIndex: index,
    stepQuote: quote,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: [],
    probe: null,
    processNote: '结果正确，但这一步需要检查。',
  };
}

function setStepValueDiagnosis(
  issue: SetStepIssue,
  status: 'process-error' | 'unknown',
): AttemptDiagnosis {
  const auxiliary = issue.kind === 'auxiliary-missing';
  const namedMismatch = issue.kind === 'named-set-mismatch';
  const missingText = issue.missing.length > 0
    ? `漏列了元素 ${issue.missing.join('、')}`
    : '的集合结果不成立';
  const reason = auxiliary
    ? status === 'process-error'
      ? `结果正确，但辅助计算${missingText}`
      : `辅助计算${missingText}`
    : namedMismatch
      ? status === 'process-error'
        ? '结果正确，但题干集合的抄写不一致'
        : '这一步与题干给出的集合不一致'
      : status === 'process-error'
        ? '结果正确，但这一步的集合结果不成立'
        : '这一步的集合结果与已知条件不一致';

  return {
    isCorrect: false,
    status,
    source: 'rules',
    reason,
    evidence: `第 ${issue.index + 1} 步「${issue.quote}」不成立。${issue.detail}`,
    weakNodeIds: [],
    learningPathIds: [],
    steps: auxiliary
      ? [
          `把第 ${issue.index + 1} 步的辅助结果补成 ${issue.expected}。`,
          '先写出 A∩B 的全部元素，再逐个从 U 中删除，核对漏掉的元素。',
          '保留后面正确的 U\\(A∪B) 结果，同时把这一行辅助计算写完整。',
        ]
      : namedMismatch
        ? [
            '对照题干重新抄写这一行的集合元素。',
            '先确认 A、B、U 的定义，再继续后面的补集计算。',
            '如果题干集合本身不确定，先回答下面的追问。',
          ]
        : [
            '对照题干给出的全集和集合，重新计算这一步。',
            '把这一步写成“左边=右边”的集合等式，再提交一次。',
            '如果无法确定该用交集还是并集，先回答下面的追问。',
          ],
    confidence: 'medium',
    firstWrongStepIndex: issue.index,
    focusStepIndex: issue.index,
    stepQuote: issue.quote,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: [],
    probe: auxiliary
      ? `这一行应得到 ${issue.expected}；你从 U 中删去交集后，漏掉了哪个元素？`
      : namedMismatch
        ? `这一行与题干给出的 ${issue.expected} 不一致；你是从哪一步开始抄错的？`
        : `这一步应得到 ${issue.expected}；你算出 ${issue.actual} 时用了哪一步运算？`,
    processNote: status === 'process-error' ? '结果正确，但这一步需要检查。' : null,
  };
}

function setStepCheckDiagnosis(
  quote: string,
  index: number,
  kind: 'complement' | 'partial',
  verifiedParts: string[],
  undefinedSymbols: string[],
  finalAnswerCorrect: boolean,
): AttemptDiagnosis {
  const partsText = verifiedParts.length
    ? `已能复算的片段为 ${verifiedParts.join('、')}；`
    : '暂时没有可复算的完整片段；';
  const complement = kind === 'complement';
  const symbols = [...new Set(undefinedSymbols.map((symbol) => symbol.toUpperCase()))];
  const symbolText = symbols.join('、');

  const reason = symbols.length
    ? finalAnswerCorrect
      ? `最终答案正确，但第 ${index + 1} 步中的 ${symbolText} 未定义，整条等式尚未核验`
      : `${symbolText} 未在题目或草稿中定义，这一步尚未核验`
    : finalAnswerCorrect
      ? '最终答案正确，但这一步尚未核验'
      : complement ? '这一步已经尝试补集，但暂时无法复算' : '这一行有一部分暂时无法复算';

  const evidence = symbols.length
    ? `第 ${index + 1} 步「${quote}」中的 ${symbolText} 没有在题目或草稿中定义，整条等式尚未核验。${partsText}不能据此确认这一步对错，也不能把它标成已确认的首错行。`
    : complement
      ? `第 ${index + 1} 步「${quote}」包含补集运算，但当前写法无法解析成完整的集合等式。${partsText}剩余部分不能据此标为已核验，请核对是否从 U 中删去了 A∪B 的全部元素。`
      : `第 ${index + 1} 步「${quote}」超出本地集合解析能力。${partsText}剩余部分不能据此标为已核验，请补成完整的集合等式。`;

  const steps = symbols.length
    ? [
        `先说明 ${symbolText} 表示哪个集合，或把它展开成题目中的集合运算。`,
        '保留原句，不把这一行当作已确认的错行。',
        `如果 ${symbolText} 是辅助结果，请补写“${symbolText}={…}”后再提交。`,
      ]
    : complement
      ? [
          '把这一步写成“U\\(A∪B)={…}”的形式。',
          '先列出 A∪B 的全部元素，再逐个从 U 中删除。',
          '核对删除后剩余的元素是否完整。',
        ]
      : [
          '保留原句，不要把它改写成系统猜测的结论。',
          '把这一行拆成每一段都能独立复算的集合等式。',
          '如果使用了补集，请写出 U 中删去了哪些元素。',
        ];

  return {
    isCorrect: finalAnswerCorrect,
    status: 'unknown',
    source: 'rules',
    reason,
    evidence,
    weakNodeIds: [],
    learningPathIds: [],
    steps,
    confidence: 'low',
    firstWrongStepIndex: null,
    focusStepIndex: index,
    stepQuote: quote,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: [],
    probe: symbols.length
      ? `${symbolText} 在题目或你的草稿中有定义吗？它表示哪个集合？`
      : complement
        ? '你能写出 U 中删去 A∪B 后剩下的全部元素吗？'
        : '你能把这一步改写成每一段都是“左边=右边”的集合等式吗？',
    processNote: finalAnswerCorrect ? '最终答案正确；这一行还没有完成核验。' : null,
  };
}

export function diagnoseBaseAttempt({
  questionId,
  finalAnswer,
  steps,
}: DiagnoseAttemptInput): AttemptDiagnosis {
  const rule = getQuestionRule(questionId);
  const studentSteps = Array.isArray(steps)
    ? steps.map((step) => (typeof step === 'string' ? step : ''))
    : [];
  const normalizedFinalAnswer = normalizeAnswer(finalAnswer);
  const finalAnswerIsCorrect = rule?.correctAnswers.includes(normalizedFinalAnswer) ?? false;

  if (!rule) {
    const base = diagnose(questionId, finalAnswer);
    return {
      ...base,
      status: 'unknown',
      weakNodeIds: [],
      learningPathIds: [],
      firstWrongStepIndex: null,
      focusStepIndex: null,
      stepQuote: null,
      matchedPatternId: null,
      correctedStep: null,
      alternativePatternIds: [],
      probe: null,
      processNote: null,
    };
  }

  const verifiedStepIndexes = new Set<number>();

  // 1. 集合运算题：逐行复算等式，再根据后续是否继续取补集判断错在哪。
  if (rule.stepModel?.kind === 'set-union-complement') {
    const analysis = analyzeSetSteps(studentSteps, rule.stepModel);
    analysis.verifiedIndexes.forEach((index) => verifiedStepIndexes.add(index));

    if (analysis.issue) {
      const pattern = analysis.issue.patternId
        ? rule.errorPatterns.find((item) => item.id === analysis.issue?.patternId)
        : undefined;
      if (pattern) {
        const status = finalAnswerIsCorrect ? 'process-error' : 'diagnosed';
        return patternDiagnosis(pattern, status, {
          firstWrongStepIndex: analysis.issue.index,
          focusStepIndex: analysis.issue.index,
          stepQuote: analysis.issue.quote,
          stepDetail: analysis.issue.detail,
          processNote: status === 'process-error' ? '结果正确，但这一步需要检查。' : null,
        });
      }
      return setStepValueDiagnosis(analysis.issue, finalAnswerIsCorrect ? 'process-error' : 'unknown');
    }

    // 有无法复算的行时始终保留待核对提示：最终答案正确也要说明整条等式尚未核验，
    // 但没有证据证明这一行错，firstWrongStepIndex 保持 null。
    if (analysis.checkStep) {
      return setStepCheckDiagnosis(
        analysis.checkStep.quote,
        analysis.checkStep.index,
        analysis.checkStep.kind,
        analysis.checkStep.verifiedParts,
        analysis.checkStep.undefinedSymbols,
        finalAnswerIsCorrect,
      );
    }

    if (finalAnswerIsCorrect) return correctDiagnosis(rule);
  }

  // 2. 代入求值题：逐行验证等式，区分代入符号错误与最后一步加法错误。
  if (rule.stepModel?.kind === 'function-substitution') {
    const analysis = analyzeFunctionSteps(studentSteps, rule.stepModel);

    if (analysis.finding) {
      const pattern = rule.errorPatterns.find((item) => item.id === analysis.finding?.patternId);
      if (pattern) {
        const status = finalAnswerIsCorrect ? 'process-error' : 'diagnosed';
        return patternDiagnosis(pattern, status, {
          firstWrongStepIndex: analysis.finding.index,
          focusStepIndex: analysis.finding.index,
          stepQuote: analysis.finding.quote,
          stepDetail: analysis.finding.detail,
          processNote: status === 'process-error' ? '结果正确，但这一步需要检查。' : null,
        });
      }
    }

    if (analysis.mismatch) {
      if (finalAnswerIsCorrect) {
        return processMismatchDiagnosis(analysis.mismatch.quote, analysis.mismatch.index);
      }
      const patterns = answerPatternsFor(rule, normalizedFinalAnswer);
      if (patterns.length > 0) {
        return ambiguousAnswerDiagnosis(
          rule,
          finalAnswer,
          patterns,
          analysis.mismatch.quote,
          analysis.mismatch.index,
        );
      }
    }

    if (
      !finalAnswerIsCorrect
      && analysis.sawSubstitution
      && analysis.reachedValue !== null
      && Math.abs(analysis.reachedValue - rule.stepModel.expectedValue) < 1e-9
    ) {
      return {
        isCorrect: false,
        status: 'unknown',
        source: 'rules',
        reason: '过程已算出正确值，但最终答案不一致',
        evidence: `步骤中的代入与计算得到 ${rule.stepModel.expectedValue}，最终答案却填了 ${finalAnswer.trim() || '空'}。可能只是抄写或最后一步转录有误，暂不据此判定知识点薄弱。`,
        weakNodeIds: [],
        learningPathIds: [],
        steps: [
          '核对最终答案是否与草稿最后一行一致。',
          '如果草稿正确，只改正最终答案后再提交一次。',
          '如果草稿还有未写出的步骤，补写最后一行等式。',
        ],
        confidence: 'medium',
        firstWrongStepIndex: null,
        focusStepIndex: null,
        stepQuote: null,
        matchedPatternId: null,
        correctedStep: null,
        alternativePatternIds: [],
        probe: '你最后写下的答案和草稿里的结果一致吗？',
        processNote: null,
      };
    }

    if (!finalAnswerIsCorrect && analysis.unrecognized) {
      return unknownStepDiagnosis(rule, finalAnswer, analysis.unrecognized.quote, analysis.unrecognized.index);
    }

    if (finalAnswerIsCorrect) return correctDiagnosis(rule);
  }

  // 2. 通用步骤签名：只把真正不成立的步骤标红；漏做最后一步只指向该行，不判错。
  for (let stepIndex = 0; stepIndex < studentSteps.length; stepIndex += 1) {
    const normalizedStep = normalizeAnswer(studentSteps[stepIndex]);
    if (!normalizedStep) continue;
    const matches = rule.errorPatterns.filter((pattern) => pattern.stepSignatures.includes(normalizedStep));

    for (const pattern of matches) {
      if (pattern.terminalOnly) {
        if (finalAnswerIsCorrect) continue;
        const laterProgress = studentSteps
          .slice(stepIndex + 1)
          .some((later) => stepShowsCorrectResult(later, rule));
        if (laterProgress) continue;
        return patternDiagnosis(pattern, 'diagnosed', {
          firstWrongStepIndex: null,
          focusStepIndex: stepIndex,
          stepQuote: studentSteps[stepIndex],
        });
      }

      // 已经复算为真的等式不能作为首错行；例如多算一次且结果正确的 A∩B。
      if (verifiedStepIndexes.has(stepIndex)) continue;

      const status = finalAnswerIsCorrect ? 'process-error' : 'diagnosed';
      return patternDiagnosis(pattern, status, {
        firstWrongStepIndex: stepIndex,
        focusStepIndex: stepIndex,
        stepQuote: studentSteps[stepIndex],
        processNote: status === 'process-error' ? '结果正确，但这一步需要检查。' : null,
      });
    }
  }

  if (finalAnswerIsCorrect) return correctDiagnosis(rule);
  const base = diagnose(questionId, finalAnswer);

  // 3. 草稿已经写出正确答案、最终答案却不同：优先提示抄写/转录，不猜知识点。
  if (studentSteps.some((step) => stepShowsCorrectResult(step, rule))) {
    return {
      isCorrect: false,
      status: 'unknown',
      source: 'rules',
      reason: '过程已出现正确结果，最终答案可能抄写有误',
      evidence: '解题过程中已经写出正确结果，但最终答案与它不一致。请先核对是否抄错，再决定是否需要知识点复习。',
      weakNodeIds: [],
      learningPathIds: [],
      steps: [
        '对照最后一行等式与最终答案输入框。',
        '只改正抄写不一致的一处，再重新提交。',
        '如果过程本身也不确定，补写一行验算。',
      ],
      confidence: 'medium',
      firstWrongStepIndex: null,
      focusStepIndex: null,
      stepQuote: null,
      matchedPatternId: null,
      correctedStep: null,
      alternativePatternIds: [],
      probe: '你草稿里的最后结果和最终答案输入框一致吗？',
      processNote: null,
    };
  }

  const answerPatterns = answerPatternsFor(rule, normalizedFinalAnswer);
  if (answerPatterns.length === 1) {
    return patternDiagnosis(answerPatterns[0], 'diagnosed');
  }
  if (answerPatterns.length > 1) {
    return ambiguousAnswerDiagnosis(rule, finalAnswer, answerPatterns, null, null);
  }

  return {
    ...base,
    status: 'unknown',
    weakNodeIds: [],
    learningPathIds: [],
    firstWrongStepIndex: null,
    focusStepIndex: null,
    stepQuote: null,
    matchedPatternId: null,
    correctedStep: null,
    alternativePatternIds: [],
    probe: '你能补写一行“左边=右边”的计算等式吗？如果写不出，请说明这一步用了什么运算。',
    processNote: null,
  };
}

/**
 * 在草稿诊断之上叠加追问补答的核验结果。
 * 补答只在草稿证据不足时生效；一旦定位到错因，错行只来自草稿或补答本身，
 * 不会因为补答而虚构“原稿第 N 行错”。
 */
function applyProbeOverlay(input: DiagnoseAttemptInput, base: AttemptDiagnosis): AttemptDiagnosis {
  if (!canStartProbe(input.questionId, base.status, base.isCorrect)) return base;
  const rule = getQuestionRule(input.questionId);
  if (!rule) return base;

  const ended = input.probeEnded === true;
  const flow = runProbeFlow(input.questionId, input.probeReplies ?? [], ended);
  const shared = {
    probeReplies: flow.replies,
    probeEnded: ended,
    probeHintUsed: input.probeHintUsed === true || flow.replies.some((reply) => reply.hintUsed),
  };

  const errorReply = flow.errorReply;
  const pattern = errorReply?.matchedPatternId
    ? rule.errorPatterns.find((item) => item.id === errorReply.matchedPatternId)
    : undefined;
  if (errorReply && pattern) {
    return {
      isCorrect: false,
      status: 'diagnosed',
      source: 'rules',
      reason: pattern.reason,
      evidence: `第 ${errorReply.index} 次补答「${errorReply.text}」：${errorReply.detail}本次结论来自补答的独立复算；草稿行号不据此推断。`,
      weakNodeIds: [pattern.weakNodeId],
      learningPathIds: buildLearningPath([pattern.weakNodeId]),
      steps: [...pattern.steps],
      confidence: 'high',
      firstWrongStepIndex: null,
      focusStepIndex: null,
      stepQuote: null,
      matchedPatternId: pattern.id,
      correctedStep: pattern.correction,
      alternativePatternIds: [],
      probe: null,
      processNote: null,
      probeQuestion: null,
      probeStageId: null,
      probeQuote: { index: errorReply.index, text: errorReply.text },
      ...shared,
    };
  }

  const lastCorrect = flow.lastCorrect;
  if (flow.allCorrect && lastCorrect) {
    return {
      ...base,
      status: 'unknown',
      isCorrect: false,
      reason: '本次补答都算对，但与先前最终答案不一致',
      evidence: `第 ${lastCorrect.index} 次补答「${lastCorrect.text}」：${lastCorrect.detail}它与最终答案「${input.finalAnswer.trim() || '空'}」不一致，不能据此反推第一次错误来自哪一步。`,
      weakNodeIds: [],
      learningPathIds: [],
      confidence: 'low',
      firstWrongStepIndex: null,
      focusStepIndex: null,
      stepQuote: null,
      matchedPatternId: null,
      correctedStep: null,
      probe: '请核对最终答案：你最后写下的答案和这次算出的结果一致吗？',
      probeQuestion: null,
      probeStageId: null,
      probeQuote: { index: lastCorrect.index, text: lastCorrect.text },
      ...shared,
    };
  }

  const confirmed = flow.replies.filter((reply) => reply.verdict === 'correct');
  const evidence = confirmed.length > 0
    ? `${base.evidence}${confirmed.map((reply) => `第 ${reply.index} 次补答「${reply.text}」：${reply.detail}`).join('')}`
    : base.evidence;

  return {
    ...base,
    evidence,
    probe: flow.pending ? flow.pending.question : (ended ? null : base.probe),
    probeQuestion: flow.pending ? flow.pending.question : null,
    probeStageId: flow.pending ? flow.pending.id : null,
    probeQuote: null,
    ...shared,
  };
}

/** 首页演示与正式练习共用的唯一判定入口。 */
export function diagnoseAttempt(input: DiagnoseAttemptInput): AttemptDiagnosis {
  return applyProbeOverlay(input, diagnoseBaseAttempt(input));
}

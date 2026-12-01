import { describe, expect, it } from 'vitest';
import { summarizeSession } from '../../engine/session';
import type { AttemptDiagnosis, AttemptStatus, PracticeAttempt } from '../../types';
import { buildPlainTextReport } from './SessionSummary';

function diagnosis(status: AttemptStatus, isCorrect: boolean, reason = ''): AttemptDiagnosis {
  return {
    isCorrect,
    status,
    source: 'rules',
    reason,
    evidence: '',
    weakNodeIds: [],
    learningPathIds: [],
    steps: [],
    confidence: 'low',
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

function attempt(
  partial: Partial<PracticeAttempt> & Pick<PracticeAttempt, 'questionId' | 'kind'>,
): PracticeAttempt {
  return {
    finalAnswer: '',
    steps: [],
    elapsedSeconds: 10,
    diagnosis: null,
    verification: 'not-required',
    selectedVariantOptionId: null,
    variantAttempts: 0,
    ...partial,
  };
}

const attempts: PracticeAttempt[] = [
  attempt({
    questionId: 'function-negative-input',
    kind: 'answered',
    finalAnswer: '6',
    steps: ['f(-1)=1+2+3=6'],
    diagnosis: diagnosis('correct', true),
    elapsedSeconds: 30,
  }),
  attempt({
    questionId: 'trial-set-union-complement',
    kind: 'answered',
    finalAnswer: '{4,5}',
    steps: ['U\\(A∪B)=C={4,5}'],
    diagnosis: diagnosis('unknown', true, '最终答案正确，但第 1 步中的 C 未定义，整条等式尚未核验。'),
  }),
  attempt({
    questionId: 'trial-function-transfer',
    kind: 'answered',
    finalAnswer: '13',
    steps: ['g(-2)=4+8+1=9'],
    diagnosis: diagnosis('process-error', false, '结果正确，但最后的加法计算有误'),
  }),
  attempt({ questionId: 'set-complement-intersection', kind: 'skipped' }),
];

describe('会话报告指标口径', () => {
  it('只把整题通过的作答计入整题通过率，并在明细保留两种过程状态', () => {
    const report = summarizeSession(attempts);

    expect(report.answered).toBe(3);
    expect(report.correct).toBe(1);
    expect(report.accuracy).toBeCloseTo(100 / 3, 5);

    const text = buildPlainTextReport(report, '验收题组');
    expect(text).toContain('整题通过：1 / 3');
    expect(text).toContain('整题通过率：33%');
    expect(text).toContain('整题通过率 = 整题通过数 ÷ 已作答数；跳过和“我不会”不计入分母。');
    expect(text).toContain('最终答案正确，但过程有错');
    expect(text).toContain('最终答案正确，但过程尚未核验');
    expect(text).not.toContain('正确率');
  });
});

import { describe, expect, it } from 'vitest';
import { questionRules } from '../data/practiceRules';
import { findAnyQuestion, TRIAL_QUESTION_IDS, trialGroup } from '../data/trial';
import { trialQuestionRules } from '../data/trialRules';
import { diagnoseAttempt } from './attempt';
import { analyzeSetSteps } from './setSteps';

describe('试用专用题与主题库隔离', () => {
  it('试用组使用 F1/S1/F2/S2 四题，但不进入主 12 题目录', () => {
    expect(trialGroup.questionIds).toEqual([...TRIAL_QUESTION_IDS]);
    expect(trialQuestionRules['trial-function-transfer']).toBeDefined();
    expect(trialQuestionRules['trial-set-union-complement']).toBeDefined();
    expect(questionRules['trial-function-transfer']).toBeUndefined();
    expect(questionRules['trial-set-union-complement']).toBeUndefined();
    expect(findAnyQuestion('trial-function-transfer')?.correctAnswer).toBe('13');
    expect(findAnyQuestion('function-negative-input')?.correctAnswer).toBe('6');
  });
});

describe('F2：g(x)=x²-4x+1 求 g(-2)', () => {
  it('正确代入与加法判为正确', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-function-transfer',
      finalAnswer: '13',
      steps: ['g(-2)=(-2)²-4×(-2)+1', 'g(-2)=4+8+1=13'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
  });

  it('把 -4×(-2) 算成 -8 时定位到该行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-function-transfer',
      finalAnswer: '-3',
      steps: ['g(-2)=4-8+1'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('transfer-linear-sign');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('g(-2)=4-8+1');
  });

  it('把 (-2)² 算成 -4 时给出平方项原因', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-function-transfer',
      finalAnswer: '5',
      steps: ['g(-2)=-4+8+1'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('transfer-square-sign');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
  });

  it('代入正确但最后加法算错时仍定位到最后一行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-function-transfer',
      finalAnswer: '9',
      steps: ['g(-2)=4+8+1=9'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('transfer-final-addition-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
  });
});

describe('F1 的反馈不提前展示 F2 原题', () => {
  it('追问、建议和变式使用另一道函数题，F2 仍保留独立计算', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'function-negative-input',
      finalAnswer: '2',
      steps: ['f(-1)=1-2+3=2'],
    });
    expect(diagnosis.matchedPatternId).toBe('negative-linear-term-sign');

    const pattern = questionRules['function-negative-input'].errorPatterns.find(
      (item) => item.id === 'negative-linear-term-sign',
    )!;
    const feedback = [
      diagnosis.reason,
      diagnosis.evidence,
      diagnosis.probe ?? '',
      diagnosis.correctedStep ?? '',
      ...diagnosis.steps,
      pattern.variant.stem,
      ...pattern.variant.options.flatMap((option) => [option.text, option.explanation]),
    ].join('\n');

    expect(feedback).not.toContain('x²-4x+1');
    expect(feedback).not.toContain('g(-2)');
    expect(feedback).not.toContain('13');
    expect(pattern.variant.stem).toContain('p(x)=x²-5x+2');

    const correctOption = pattern.variant.options.find(
      (option) => option.id === pattern.variant.correctOptionId,
    )!;
    expect(correctOption.text).toBe('16');
    expect(correctOption.explanation).toContain('4+10+2=16');

    const f2 = findAnyQuestion('trial-function-transfer')!;
    expect(f2.stem).toContain('g(x)=x²-4x+1');
    expect(f2.correctAnswer).toBe('13');
  });
});

describe('S2：U={1,2,3,4,5}，求 U\\(A∪B)', () => {
  it('正确中间步骤加正确补集判为正确，不把 A∪B 标红', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
  });

  it('停在 A∪B 当最终答案时只提示漏步，不把正确中间步骤标红', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{1,2,3}',
      steps: ['A∪B={1,2,3}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-union-complement-omitted');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBe(0);
  });

  it('多算一次交集但等式成立时，不把正确中间步骤标成首错行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A∩B={2}', 'A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
    expect(diagnosis.matchedPatternId).toBeNull();
  });

  it('只提交交集答案时从最终答案推断，不把真实等式标成首错行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{2}',
      steps: ['A∩B={2}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-union-as-intersection');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
    expect(diagnosis.evidence).toContain('仅凭最终答案推断');
  });

  it('把并集写成交集并继续使用该错误结果时，指向写错的那一行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{1,3,4,5}',
      steps: ['A∪B={2}', 'U\\{2}={1,3,4,5}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-union-as-intersection');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('A∪B={2}');
    expect(diagnosis.evidence).toContain('第 1 步');
  });

  it('已经做了补集但漏列元素时，指向补集行而不是并集行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{5}',
      steps: ['A∪B={1,2,3}', 'U\\{1,2,3}={5}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-complement-missing-elements');
    expect(diagnosis.firstWrongStepIndex).toBe(1);
    expect(diagnosis.focusStepIndex).toBe(1);
    expect(diagnosis.stepQuote).toBe('U\\{1,2,3}={5}');
    expect(diagnosis.evidence).toContain('漏列了元素 4');
    expect(diagnosis.reason).not.toContain('漏掉了最后的补集');
  });

  it('最终答案正确但补集行漏元素时，分别标记结果正确与这一步需要检查', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A∪B={1,2,3}', 'U\\{1,2,3}={5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.matchedPatternId).toBe('trial-complement-missing-elements');
    expect(diagnosis.firstWrongStepIndex).toBe(1);
    expect(diagnosis.processNote).toContain('结果正确');
  });

  it('补集步骤写法无法复算时提示核对这一行，不再提示漏做补集', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{5}',
      steps: ['A∪B={1,2,3}', '取补集得到 5'],
    });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBe(1);
    expect(diagnosis.stepQuote).toBe('取补集得到 5');
    expect(diagnosis.probe).toContain('删去 A∪B');
  });

  it('额外算了一个成立的交集补集时，不把它标成首错行', () => {
    for (const step of ['U\\(A∩B)={1,3,4,5}', 'U\\{2}={1,3,4,5}']) {
      const diagnosis = diagnoseAttempt({
        questionId: 'trial-set-union-complement',
        finalAnswer: '{4,5}',
        steps: [step, 'A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
      });
      expect(diagnosis.status).toBe('correct');
      expect(diagnosis.firstWrongStepIndex).toBeNull();
      expect(diagnosis.focusStepIndex).toBeNull();
    }
  });

  it('辅助等式成立但最终交了交集补集时，只提示核对所求对象', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{1,3,4,5}',
      steps: ['U\\(A∩B)={1,3,4,5}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-complement-of-intersection');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
    expect(diagnosis.reason).toContain('交集');
  });

  it('多等号链中的中间关系不成立时，定位整行而不是只看最后答案', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A∪B={1,2}={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('A∪B={1,2}={1,2,3}');
    expect(diagnosis.evidence).toContain('第 1 步第 2 段');
    expect(diagnosis.processNote).toContain('结果正确');
  });

  it('多等号链全链成立时通过', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∪B)=U\\{1,2,3}={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
  });

  it('多等号链中间用错交集补集时，即使末尾正确也指出错误', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∪B)=U\\{2}={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.matchedPatternId).toBe('trial-complement-of-intersection');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('U\\(A∪B)=U\\{2}={4,5}');
    expect(diagnosis.evidence).toContain('第 2 段');
  });

  it('超出解析能力时说明已验证到哪一步，不把整步标成已核验', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{5}',
      steps: ['U\\(A∪B)=补集那一步={4,5}'],
    });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.evidence).toContain('已能复算的片段为 {4,5}');
    expect(diagnosis.evidence).toContain('不能据此标为已核验');
  });

  it('最终答案正确但中间写了未定义的 C 时，同时保留答案正确与待核对提示', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∪B)=C={4,5}'],
    });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.isCorrect).toBe(true);
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('U\\(A∪B)=C={4,5}');
    expect(diagnosis.reason).toContain('最终答案正确');
    expect(diagnosis.evidence).toContain('C 没有在题目或草稿中定义');
    expect(diagnosis.evidence).toContain('整条等式尚未核验');
    expect(diagnosis.matchedPatternId).toBeNull();
  });

  it('同样的未定义 C 草稿改为错误答案时，待核对提示仍在且不判对', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{5}',
      steps: ['U\\(A∪B)=C={4,5}'],
    });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.isCorrect).toBe(false);
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('U\\(A∪B)=C={4,5}');
    expect(diagnosis.evidence).toContain('C 没有在题目或草稿中定义');
  });

  it('同一行拆成成立的多段等式时正常通过', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∪B)=U\\{1,2,3}={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
  });

  it('直接抄写题干集合 A、B、U 时按题干模型复算通过', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A={1,2}', 'B={2,3}', 'U={1,2,3,4,5}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
  });

  it('抄错题干集合 A 时定位第 1 行并保留原句', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A={1,3}', 'B={2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('A={1,3}');
    expect(diagnosis.evidence).toContain('第 1 步「A={1,3}」');
    expect(diagnosis.evidence).toContain('题干中的 A={1,2}');
  });

  it('抄错全集 U 时同样定位该行', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U={1,2,3,4}', 'A={1,2}', 'B={2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('U={1,2,3,4}');
    expect(diagnosis.evidence).toContain('题干中的 U={1,2,3,4,5}');
  });

  it('集合行换序或元素换序后仍按题干模型复算', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U={5,4,3,2,1}', 'B={3,2}', 'A={2,1}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
  });

  it('集合名与取值来自题干模型，不依赖样例数字', () => {
    const analysis = analyzeSetSteps(
      ['X={1,2,4}', 'Y={3,4}', 'V={1,2,3,4,5,6}', 'V\\(X∪Y)={5,6}'],
      {
        kind: 'set-union-complement',
        labels: { universe: 'V', a: 'X', b: 'Y' },
        universe: ['1', '2', '3', '4', '5', '6'],
        a: ['1', '2', '4'],
        b: ['3', '4'],
        unionAsIntersectionPatternId: 'union-pattern',
        complementOfIntersectionPatternId: 'complement-pattern',
        complementMismatchPatternId: 'mismatch-pattern',
      },
    );
    expect(analysis.issue).toBeNull();
    expect(analysis.checkStep).toBeNull();
    expect(analysis.verifiedIndexes.size).toBe(4);
  });

  it('题干集合行存在时，未定义的 C 仍保留待核验提示', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['A={1,2}', 'B={2,3}', 'U\\(A∪B)=C={4,5}'],
    });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.isCorrect).toBe(true);
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBe(2);
    expect(diagnosis.stepQuote).toBe('U\\(A∪B)=C={4,5}');
    expect(diagnosis.evidence).toContain('C 没有在题目或草稿中定义');
  });

  it('辅助计算漏列元素时指向第 1 行，并按实际集合差异生成错因', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∩B)={1,3,4}', 'A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.focusStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('U\\(A∩B)={1,3,4}');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.reason).toContain('辅助计算漏列了元素 5');
    expect(diagnosis.evidence).toContain('第 1 步「U\\(A∩B)={1,3,4}」');
    expect(diagnosis.evidence).toContain('应为 {1,3,4,5}');
    expect(diagnosis.evidence).toContain('漏列了元素 5');
    expect(diagnosis.processNote).toContain('结果正确');
  });

  it('用 U\\{2} 写辅助计算时，同样识别为漏列而不是取错集合', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\{2}={1,3,4}', 'A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.reason).toContain('辅助计算漏列了元素 5');
    expect(diagnosis.evidence).toContain('应为 {1,3,4,5}');
  });

  it('把辅助计算补全后整份作答通过，首错行为空', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∩B)={1,3,4,5}', 'A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
  });

  it('把所求并集补集换成交集补集时，指出具体错误关系', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∪B)=U\\{2}={1,3,4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.matchedPatternId).toBe('trial-complement-of-intersection');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.evidence).toContain('换成了交集 A∩B={2} 的补集 {1,3,4,5}');
  });

  it('漏列元素随实际集合差异生成，不固定为 5', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{4,5}',
      steps: ['U\\(A∩B)={1,3,5}', 'A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
    });
    expect(diagnosis.status).toBe('process-error');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.reason).toContain('辅助计算漏列了元素 4');
    expect(diagnosis.evidence).toContain('漏列了元素 4');
  });
});

describe('试用专用题的陌生错答', () => {
  it.each([
    ['trial-function-transfer', '7', '函数值求解'],
    ['trial-set-union-complement', '{7}', '集合运算'],
  ])('%s 知道题目存在，并给出与本题相关的补充步骤提示', (questionId, answer, label) => {
    const diagnosis = diagnoseAttempt({ questionId, finalAnswer: answer, steps: [] });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.evidence).toContain('本题');
    expect(diagnosis.evidence).not.toContain('未找到该题目');
    expect(diagnosis.steps.join('\n')).toContain(label);
  });

  it('真正未知的题目 ID 仍保留原来的“未找到”处理', () => {
    const diagnosis = diagnoseAttempt({ questionId: 'missing-question', finalAnswer: '陌生错答', steps: [] });
    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.evidence).toContain('未找到该题目');
  });
});

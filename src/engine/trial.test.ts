import { describe, expect, it } from 'vitest';
import { questionRules } from '../data/practiceRules';
import { findAnyQuestion, TRIAL_QUESTION_IDS, trialGroup } from '../data/trial';
import { trialQuestionRules } from '../data/trialRules';
import { diagnoseAttempt } from './attempt';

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

  it('把并集误作交集时给出交集原因', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{2}',
      steps: ['A∩B={2}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-union-as-intersection');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
  });

  it('取交集补集时能区分并集与交集', () => {
    const diagnosis = diagnoseAttempt({
      questionId: 'trial-set-union-complement',
      finalAnswer: '{1,3,4,5}',
      steps: ['U\\{2}={1,3,4,5}'],
    });
    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('trial-complement-of-intersection');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
  });
});

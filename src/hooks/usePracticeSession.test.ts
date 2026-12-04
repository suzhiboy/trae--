import { describe, expect, it } from 'vitest';
import { getPracticeGroup } from '../data/practiceGroups';
import {
  initialPracticeState,
  parseActiveSession,
  practiceReducer,
  type PracticeSessionState,
} from './usePracticeSession';

function startFunctionGroup(): PracticeSessionState {
  const group = getPracticeGroup('function')!;
  return practiceReducer(initialPracticeState, {
    type: 'START_GROUP',
    groupId: group.id,
    questionIds: group.questionIds,
    sessionId: 'test-session',
  });
}

function answer(state: PracticeSessionState, value: string, step?: string): PracticeSessionState {
  let next = practiceReducer(state, { type: 'EDIT_ANSWER', value });
  if (step !== undefined) next = practiceReducer(next, { type: 'EDIT_STEP', index: 0, value: step });
  return next;
}

describe('practiceReducer 的诊断、变式与修改失效', () => {
  it('恢复最早错误步骤、变式结果和本题用时，计时在诊断后暂停', () => {
    let state = answer(startFunctionGroup(), '2', 'f(-1)=1-2+3');
    state = practiceReducer(state, { type: 'TICK' });
    state = practiceReducer(state, { type: 'TICK' });
    state = practiceReducer(state, { type: 'SUBMIT' });

    expect(state.phase).toBe('diagnosed');
    expect(state.drafts[0].diagnosis).toMatchObject({
      status: 'diagnosed',
      firstWrongStepIndex: 0,
      matchedPatternId: 'negative-linear-term-sign',
    });

    state = practiceReducer(state, { type: 'OPEN_VARIANT' });
    state = practiceReducer(state, { type: 'SELECT_VARIANT', optionId: 'c' });
    state = practiceReducer(state, { type: 'TICK' });
    expect(state.phase).toBe('verifying');
    expect(state.drafts[0].verification).toBe('corrected');
    expect(state.drafts[0].variantAttempts).toBe(1);
    expect(state.drafts[0].elapsedSeconds).toBe(2);

    const restored = parseActiveSession(JSON.stringify(state));
    expect(restored?.drafts[0]).toMatchObject({
      finalAnswer: '2',
      steps: ['f(-1)=1-2+3'],
      elapsedSeconds: 2,
      verification: 'corrected',
      selectedVariantOptionId: 'c',
      variantAttempts: 1,
    });
    expect(restored?.phase).toBe('verifying');
    expect(restored?.drafts[0].diagnosis?.firstWrongStepIndex).toBe(0);
  });

  it('诊断后的任何答案或步骤修改都会清除旧结论和变式', () => {
    let state = answer(startFunctionGroup(), '2', 'f(-1)=1-2+3');
    state = practiceReducer(state, { type: 'SUBMIT' });
    state = practiceReducer(state, { type: 'OPEN_VARIANT' });
    state = practiceReducer(state, { type: 'SELECT_VARIANT', optionId: 'a' });
    expect(state.drafts[0].verification).toBe('needs-review');
    expect(state.drafts[0].variantAttempts).toBe(1);

    state = practiceReducer(state, { type: 'EDIT_ANSWER', value: '4' });
    expect(state.phase).toBe('answering');
    expect(state.drafts[0].diagnosis).toBeNull();
    expect(state.drafts[0].verification).toBe('not-required');
    expect(state.drafts[0].selectedVariantOptionId).toBeNull();
    expect(state.drafts[0].variantAttempts).toBe(0);

    state = practiceReducer(state, { type: 'SUBMIT' });
    state = practiceReducer(state, { type: 'ADD_STEP', index: 0 });
    expect(state.phase).toBe('answering');
    expect(state.drafts[0].diagnosis).toBeNull();
    expect(state.drafts[0].steps).toHaveLength(2);
  });

  it('最终答案正确但过程有明确错误时，仍开放变式验证', () => {
    let state = answer(startFunctionGroup(), '6', 'f(-1)=1-2+3');
    state = practiceReducer(state, { type: 'SUBMIT' });
    expect(state.drafts[0].diagnosis?.status).toBe('process-error');
    expect(state.drafts[0].diagnosis?.processNote).toContain('结果正确');
    expect(state.drafts[0].verification).toBe('pending');

    state = practiceReducer(state, { type: 'OPEN_VARIANT' });
    expect(state.phase).toBe('verifying');
    state = practiceReducer(state, { type: 'SELECT_VARIANT', optionId: 'c' });
    expect(state.drafts[0].verification).toBe('corrected');
  });

  it('变式首次答对与重试后答对可区分', () => {
    let firstTry = answer(startFunctionGroup(), '2', 'f(-1)=1-2+3');
    firstTry = practiceReducer(firstTry, { type: 'SUBMIT' });
    firstTry = practiceReducer(firstTry, { type: 'OPEN_VARIANT' });
    firstTry = practiceReducer(firstTry, { type: 'SELECT_VARIANT', optionId: 'c' });
    expect(firstTry.drafts[0].variantAttempts).toBe(1);
    expect(firstTry.drafts[0].verification).toBe('corrected');
    expect(firstTry.announcement).toContain('首次');

    let retry = answer(startFunctionGroup(), '2', 'f(-1)=1-2+3');
    retry = practiceReducer(retry, { type: 'SUBMIT' });
    retry = practiceReducer(retry, { type: 'OPEN_VARIANT' });
    retry = practiceReducer(retry, { type: 'SELECT_VARIANT', optionId: 'a' });
    retry = practiceReducer(retry, { type: 'SELECT_VARIANT', optionId: 'c' });
    expect(retry.drafts[0].variantAttempts).toBe(2);
    expect(retry.drafts[0].verification).toBe('corrected');
    expect(retry.announcement).toContain('第 2 次');
  });

  it('错行和最终答案都改对并重新提交后，旧高亮、薄弱点和变式结果全部清除', () => {
    let state = answer(startFunctionGroup(), '2', 'f(-1)=1-2+3=2');
    state = practiceReducer(state, { type: 'SUBMIT' });
    expect(state.drafts[0].diagnosis).toMatchObject({
      status: 'diagnosed',
      firstWrongStepIndex: 0,
      matchedPatternId: 'negative-linear-term-sign',
    });
    expect(state.drafts[0].diagnosis?.weakNodeIds).toEqual(['function-value']);

    state = practiceReducer(state, { type: 'EDIT_ANSWER', value: '6' });
    state = practiceReducer(state, { type: 'EDIT_STEP', index: 0, value: 'f(-1)=1+2+3=6' });
    expect(state.drafts[0].diagnosis).toBeNull();
    expect(state.drafts[0].verification).toBe('not-required');
    expect(state.drafts[0].variantAttempts).toBe(0);

    state = practiceReducer(state, { type: 'SUBMIT' });
    expect(state.drafts[0].diagnosis).toMatchObject({
      status: 'correct',
      isCorrect: true,
      firstWrongStepIndex: null,
      focusStepIndex: null,
      matchedPatternId: null,
      weakNodeIds: [],
      learningPathIds: [],
    });
    expect(state.drafts[0].verification).toBe('not-required');
  });
});

describe('practiceReducer 的会话报告与错题重练', () => {
  it('“我不会”不诊断，报告后只重练 diagnosed/process-error/unknown', () => {
    let state = answer(startFunctionGroup(), '2', 'f(-1)=1-2+3');
    state = practiceReducer(state, { type: 'SUBMIT' });
    state = practiceReducer(state, { type: 'NEXT' });
    state = practiceReducer(state, { type: 'UNANSWERED' });

    expect(state.phase).toBe('summary');
    expect(state.report).toMatchObject({ total: 2, answered: 1, diagnosed: 1, skipped: 0 });
    expect(state.report?.attempts[1]).toMatchObject({ kind: 'unanswered', diagnosis: null });
    expect(state.report?.weakNodeIds).toEqual(['function-value']);

    state = practiceReducer(state, { type: 'REDO_WRONG', sessionId: 'redo-session' });
    expect(state.phase).toBe('answering');
    expect(state.groupId).toBe('redo');
    expect(state.questionIds).toEqual(['function-negative-input']);
    expect(state.attempts).toEqual([]);
    expect(state.report).toBeNull();
  });

  it('持久化校验拒绝未知题目 ID', () => {
    const state = startFunctionGroup();
    const corrupted = { ...state, questionIds: ['missing-question'] };
    expect(parseActiveSession(JSON.stringify(corrupted))).toBeNull();
    expect(parseActiveSession('{not-json')).toBeNull();
  });
});

describe('practiceReducer 的追问补答', () => {
  function submitAnswerOnly(): PracticeSessionState {
    let state = practiceReducer(startFunctionGroup(), { type: 'EDIT_ANSWER', value: '2' });
    state = practiceReducer(state, { type: 'SUBMIT' });
    return state;
  }

  it('只答 2 时给出可回答的追问，补答 A 后定位错因并开放变式', () => {
    let state = submitAnswerOnly();
    expect(state.drafts[0].diagnosis?.probeQuestion).toContain('-2x');
    expect(state.drafts[0].diagnosis?.probeStageId).toBe('linear-term');

    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    expect(state.drafts[0].diagnosis).toMatchObject({
      status: 'diagnosed',
      matchedPatternId: 'negative-linear-term-sign',
      firstWrongStepIndex: null,
      stepQuote: null,
    });
    expect(state.drafts[0].diagnosis?.evidence).toContain('第 1 次补答');
    expect(state.drafts[0].verification).toBe('pending');
    expect(state.drafts[0].probeReplies).toHaveLength(1);

    state = practiceReducer(state, { type: 'OPEN_VARIANT' });
    expect(state.phase).toBe('verifying');
  });

  it('补答 B 算对后继续追问求和，写错后定位加法错因', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=+2' });
    expect(state.drafts[0].diagnosis?.status).toBe('unknown');
    expect(state.drafts[0].diagnosis?.probeStageId).toBe('final-sum');

    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '1+2+3=2' });
    expect(state.drafts[0].diagnosis).toMatchObject({
      status: 'diagnosed',
      matchedPatternId: 'final-addition-error',
      firstWrongStepIndex: null,
    });
    expect(state.drafts[0].diagnosis?.evidence).toContain('第 2 次补答');
    expect(state.drafts[0].probeReplies).toHaveLength(2);
  });

  it('同一份补答提交两次不重复计数', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '我不确定' });
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '我不确定' });

    expect(state.drafts[0].probeReplies).toHaveLength(1);
    expect(state.announcement).toContain('不重复计数');

    // 已定位错因后没有待答问题，再提交同一句也不会新增记录。
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    expect(state.drafts[0].probeReplies).toHaveLength(2);
  });

  it('写“不确定”保持证据不足，可继续补写也可结束', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '我不确定' });
    expect(state.drafts[0].diagnosis?.status).toBe('unknown');
    expect(state.drafts[0].diagnosis?.weakNodeIds).toEqual([]);
    expect(state.drafts[0].diagnosis?.probeQuestion).toContain('-2x');

    state = practiceReducer(state, { type: 'END_PROBE' });
    expect(state.drafts[0].diagnosis?.probeQuestion).toBeNull();
    expect(state.drafts[0].probeEnded).toBe(true);
  });

  it('改稿后撤销待答追问与旧诊断，重新提交按新输入诊断，首次作答仍保留', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    state = practiceReducer(state, { type: 'EDIT_ANSWER', value: '6' });
    state = practiceReducer(state, { type: 'EDIT_STEP', index: 0, value: 'f(-1)=1+2+3=6' });

    expect(state.phase).toBe('answering');
    expect(state.drafts[0].diagnosis).toBeNull();
    expect(state.drafts[0].probeEnded).toBe(false);

    state = practiceReducer(state, { type: 'SUBMIT' });
    expect(state.drafts[0].diagnosis?.status).toBe('correct');
    expect(state.drafts[0].attemptVersion).toBe(2);
    expect(state.drafts[0].submissions).toHaveLength(2);
    expect(state.drafts[0].submissions[0]).toMatchObject({ finalAnswer: '2', steps: [''] });
    // 旧版本的补答保留在记录里，但不再参与当前结论。
    expect(state.drafts[0].probeReplies).toHaveLength(1);
    expect(state.drafts[0].diagnosis?.probeQuestion).toBeUndefined();
  });

  it('同一份输入重复提交不产生新的作答版本', () => {
    let state = submitAnswerOnly();
    const before = state.drafts[0].attemptVersion;
    state = practiceReducer(state, { type: 'EDIT_ANSWER', value: '2' });
    state = practiceReducer(state, { type: 'SUBMIT' });

    expect(state.drafts[0].attemptVersion).toBe(before);
    expect(state.drafts[0].submissions).toHaveLength(1);
  });

  it('查看提示会被记录，报告可回看首次作答、补答原文与变式的每次选择', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'SHOW_PROBE_HINT' });
    expect(state.drafts[0].probeHintUsed).toBe(true);

    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    expect(state.drafts[0].probeReplies[0].hintUsed).toBe(true);

    state = practiceReducer(state, { type: 'OPEN_VARIANT' });
    state = practiceReducer(state, { type: 'SELECT_VARIANT', optionId: 'a' });
    state = practiceReducer(state, { type: 'SELECT_VARIANT', optionId: 'c' });
    expect(state.drafts[0].variantChoices).toEqual([
      { optionId: 'a', correct: false },
      { optionId: 'c', correct: true },
    ]);
    expect(state.drafts[0].verification).toBe('corrected');

    state = practiceReducer(state, { type: 'NEXT' });
    const attempt = state.attempts[0];
    expect(attempt.submissions?.[0]).toMatchObject({ finalAnswer: '2' });
    expect(attempt.probeReplies?.[0]).toMatchObject({ text: '-2×(-1)=-2', hintUsed: true });
    expect(attempt.probeHintUsed).toBe(true);
    expect(attempt.variantChoices).toHaveLength(2);
  });

  it('恢复会话时保留补答、提交记录与变式选择', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    state = practiceReducer(state, { type: 'OPEN_VARIANT' });
    state = practiceReducer(state, { type: 'SELECT_VARIANT', optionId: 'c' });

    const restored = parseActiveSession(JSON.stringify(state));
    expect(restored?.drafts[0].probeReplies).toHaveLength(1);
    expect(restored?.drafts[0].submissions).toHaveLength(1);
    expect(restored?.drafts[0].variantChoices).toEqual([{ optionId: 'c', correct: true }]);
    expect(restored?.drafts[0].diagnosis?.matchedPatternId).toBe('negative-linear-term-sign');
  });

  it('迟到的 AI 结果不能覆盖已有补答证据', () => {
    let state = submitAnswerOnly();
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '我不确定' });
    const before = state.drafts[0].diagnosis;

    state = practiceReducer(state, {
      type: 'APPLY_AI',
      questionId: 'function-negative-input',
      finalAnswer: '2',
      diagnosis: { ...before!, source: 'ai', reason: 'AI 推断' },
    });

    expect(state.drafts[0].diagnosis?.source).toBe('rules');
  });
});

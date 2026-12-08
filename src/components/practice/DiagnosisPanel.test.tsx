import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { findAnyQuestion } from '../../data/trial';
import { aiFallbackQuestion } from '../../hooks/trialSession';
import {
  initialPracticeState,
  practiceReducer,
  type PracticeSessionState,
} from '../../hooks/usePracticeSession';
import type { AttemptDiagnosis } from '../../types';
import DiagnosisPanel from './DiagnosisPanel';

const questionId = 'function-negative-input';
const question = findAnyQuestion(questionId)!;

function start(): PracticeSessionState {
  return practiceReducer(initialPracticeState, {
    type: 'START_GROUP',
    groupId: 'function',
    questionIds: [questionId],
    sessionId: 'diagnosis-panel-test',
  });
}

function submit(
  state: PracticeSessionState,
  finalAnswer: string,
  steps: string[] = [],
): PracticeSessionState {
  let next = practiceReducer(state, { type: 'EDIT_ANSWER', value: finalAnswer });
  while (next.drafts[0].steps.length < Math.max(1, steps.length)) {
    next = practiceReducer(next, { type: 'ADD_STEP', index: next.drafts[0].steps.length - 1 });
  }
  steps.forEach((value, index) => {
    next = practiceReducer(next, { type: 'EDIT_STEP', index, value });
  });
  return practiceReducer(next, { type: 'SUBMIT' });
}

function renderCard(state: PracticeSessionState): string {
  return renderToStaticMarkup(
    <DiagnosisPanel
      question={question}
      draft={state.drafts[0]}
      verifying={false}
      dispatch={() => {}}
    />,
  );
}

describe('正式练习诊断卡：追问期间不泄露答案', () => {
  it('只填 2 时只有一个待答问题，不显示参考答案、求和式和建议步骤', () => {
    const state = submit(start(), '2');
    expect(state.drafts[0].diagnosis?.probeStageId).toBe('linear-term');

    const html = renderCard(state);

    expect(html).toContain('把 x=-1 代入后，-2x 这一项是多少？');
    expect((html.match(/practice-probe__question/g) ?? [])).toHaveLength(1);
    expect(html).not.toContain('参考答案');
    expect(html).not.toContain('1+2+3');
    expect(html).not.toContain('建议步骤');
    expect(html).not.toContain('practice-probe-hint-text');
  });

  it('补答 +2 后只确认一次项，并继续追问如何求和，仍不显示答案', () => {
    let state = submit(start(), '2');
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '+2' });

    expect(state.drafts[0].diagnosis?.probeStageId).toBe('final-sum');
    expect(state.drafts[0].diagnosis?.probeReplies?.[0]).toMatchObject({
      verdict: 'correct',
      text: '+2',
    });

    const html = renderCard(state);

    expect(html).toContain('本次这一项算对');
    expect(html).toContain('+2');
    expect(html).toContain('你当时把哪几个数相加，得到多少？');
    expect((html.match(/practice-probe__question/g) ?? [])).toHaveLength(1);
    expect(html).not.toContain('参考答案');
    expect(html).not.toContain('1+2+3');
    expect(html).not.toContain('建议步骤');
  });

  it('全对时没有追问框，也不会因为之前答错残留待答问题', () => {
    let state = submit(start(), '2');
    state = practiceReducer(state, { type: 'EDIT_ANSWER', value: '6' });
    state = practiceReducer(state, { type: 'EDIT_STEP', index: 0, value: 'f(-1)=1+2+3=6' });
    state = practiceReducer(state, { type: 'SUBMIT' });

    expect(state.drafts[0].diagnosis?.status).toBe('correct');
    const html = renderCard(state);
    expect(html).not.toContain('practice-probe-input');
    expect(html).not.toContain('把 x=-1 代入后');
  });
});

describe('本地待答追问阻止 AI 兜底', () => {
  it('诊断带 probeStageId 时返回 null，上游请求次数为 0', () => {
    const state = submit(start(), '2');
    expect(state.drafts[0].diagnosis?.probeStageId).toBe('linear-term');
    expect(aiFallbackQuestion(state)).toBeNull();
  });

  it('学生主动结束追问后也只依据本地补答，不再请求 AI', () => {
    let state = submit(start(), '2');
    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '暂时不会' });
    state = practiceReducer(state, { type: 'END_PROBE' });
    expect(state.drafts[0].diagnosis?.probeStageId).toBeNull();
    expect(aiFallbackQuestion(state)).toBeNull();
  });

  it('没有本地待答问题时仍保留 AI 兜底入口', () => {
    const fallbackState = {
      groupId: 'set',
      phase: 'diagnosed',
      sessionId: 'fallback-session',
      currentIndex: 0,
      drafts: [{
        questionId: 'set-union-basic',
        finalAnswer: '999',
        steps: [],
        diagnosis: {
          status: 'unknown',
          source: 'rules',
          probeStageId: null,
        } as AttemptDiagnosis,
      }],
    };

    expect(aiFallbackQuestion(fallbackState)?.id).toBe('set-union-basic');
  });

  it('待答状态下迟到的 AI 结论会被 reducer 拒绝', () => {
    const state = submit(start(), '2');
    const before = state.drafts[0].diagnosis;
    const aiDiagnosis: AttemptDiagnosis = {
      ...before!,
      source: 'ai',
      reason: '迟到的 AI 推断',
      probeStageId: null,
    };

    const next = practiceReducer(state, {
      type: 'APPLY_AI',
      questionId,
      finalAnswer: '2',
      diagnosis: aiDiagnosis,
    });

    expect(next.drafts[0].diagnosis).toBe(before);
    expect(next.drafts[0].diagnosis?.probeStageId).toBe('linear-term');
  });
});

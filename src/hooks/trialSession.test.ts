import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPracticeGroup } from '../data/practiceGroups';
import { checkAiHealth } from '../services/freeformDiagnosis';
import { fetchAiDiagnosis } from '../services/aiDiagnosis';
import { recordTrialSubmission, toTrialCsv, type TrialAnswerRecord } from '../services/trialRecords';
import {
  aiFallbackQuestion,
  isTrialSession,
  trialRenderMode,
  trialSubmissionCandidate,
} from './trialSession';
import {
  initialPracticeState,
  parseActiveSession,
  practiceReducer,
  type PracticeSessionState,
} from './usePracticeSession';

function startSession(groupId: string, questionIds: string[], sessionId: string): PracticeSessionState {
  return practiceReducer(initialPracticeState, {
    type: 'START_GROUP',
    groupId,
    questionIds,
    sessionId,
  });
}

function writeSteps(state: PracticeSessionState, steps: string[]): PracticeSessionState {
  let next = state;
  while (next.drafts[next.currentIndex].steps.length < steps.length) {
    next = practiceReducer(next, {
      type: 'ADD_STEP',
      index: next.drafts[next.currentIndex].steps.length - 1,
    });
  }
  steps.forEach((value, index) => {
    next = practiceReducer(next, { type: 'EDIT_STEP', index, value });
  });
  return next;
}

function submit(
  state: PracticeSessionState,
  finalAnswer: string,
  steps: string[] = [''],
): PracticeSessionState {
  const edited = writeSteps(
    practiceReducer(state, { type: 'EDIT_ANSWER', value: finalAnswer }),
    steps,
  );
  return practiceReducer(edited, { type: 'SUBMIT' });
}

function recordCurrent(state: PracticeSessionState, records: TrialAnswerRecord[] = []): TrialAnswerRecord[] {
  const candidate = trialSubmissionCandidate(state, 'S01');
  expect(candidate).not.toBeNull();
  return recordTrialSubmission(records, candidate!).records;
}

describe('试用会话的模式判断', () => {
  it('普通首页恢复未完成的试用会话时只提示回到入口，返回后按原编号继续', () => {
    const group = getPracticeGroup('trial')!;
    let state = startSession(group.id, group.questionIds, 'trial-session');
    state = submit(state, '2', ['f(-1)=1-2+3']);
    expect(state.drafts[0].diagnosis?.status).toBe('diagnosed');

    let records = recordCurrent(state);
    expect(records[0]).toMatchObject({ answerId: 'A01', studentId: 'S01', questionLabel: 'F1' });
    state = practiceReducer(state, { type: 'NEXT' });

    // 关闭页面后从不带 ?trial=1 的普通首页恢复。
    const restored = parseActiveSession(JSON.stringify(state));
    expect(restored).not.toBeNull();
    expect(restored?.groupId).toBe('trial');
    expect(restored?.currentIndex).toBe(1);
    expect(isTrialSession(restored!)).toBe(true);
    expect(trialRenderMode(false, restored!)).toBe('handoff');
    expect(trialRenderMode(true, restored!)).toBe('trial');
    // 普通首页不渲染答题区，也不会产生新的试用作答。
    expect(trialSubmissionCandidate(restored!, 'S01')).toBeNull();
    expect(records).toHaveLength(1);

    // 回到试用入口，用同一会话完成 S1。
    const resumed = submit(restored!, '{3,4}', ['A∩B={3,4}']);
    expect(resumed.drafts[1].diagnosis?.status).toBe('diagnosed');
    records = recordCurrent(resumed, records);
    expect(records.map((record) => ({
      answerId: record.answerId,
      studentId: record.studentId,
      label: record.questionLabel,
      submissions: record.submissions.length,
    }))).toEqual([
      { answerId: 'A01', studentId: 'S01', label: 'F1', submissions: 1 },
      { answerId: 'A02', studentId: 'S01', label: 'S1', submissions: 1 },
    ]);

    const csv = toTrialCsv(records);
    expect(csv).toContain('A01,S01,F1,2,');
    expect(csv).toContain('A02,S01,S1,"{3,4}"');
    expect(csv.match(/,首次\r\n/g)).toHaveLength(2);
  });

  it('已完成试用在普通首页恢复普通题组，旧存储可继续读取', () => {
    const group = getPracticeGroup('trial')!;
    let state = startSession(group.id, group.questionIds, 'trial-completed-session');
    state = submit(state, '6', ['f(-1)=1+2+3=6']);
    const first = trialSubmissionCandidate(state, 'S01');
    expect(first).not.toBeNull();
    const records = recordTrialSubmission([], first!).records;
    expect(records).toHaveLength(1);

    state = practiceReducer(state, { type: 'NEXT' });
    state = practiceReducer(state, { type: 'SKIP' });
    state = practiceReducer(state, { type: 'SKIP' });
    state = practiceReducer(state, { type: 'SKIP' });
    expect(state.phase).toBe('summary');

    const restored = parseActiveSession(JSON.stringify(state));
    expect(restored).not.toBeNull();
    expect(restored?.phase).toBe('summary');
    expect(isTrialSession(restored!)).toBe(true);
    expect(trialRenderMode(false, restored!)).toBe('normal');
    expect(trialRenderMode(true, restored!)).toBe('trial');

    const normal = practiceReducer(restored!, {
      type: 'START_GROUP',
      groupId: 'function',
      questionIds: ['function-negative-input'],
      sessionId: 'normal-after-trial',
    });
    expect(normal.groupId).toBe('function');
    expect(normal.phase).toBe('answering');

    const answered = submit(normal, '6', ['f(-1)=1+2+3=6']);
    expect(trialSubmissionCandidate(answered, 'S01')).toBeNull();
    expect(records).toHaveLength(1);
  });

  it('普通练习刷新后仍按原题组恢复，且不属于试用会话', () => {
    const group = getPracticeGroup('function')!;
    let state = startSession(group.id, group.questionIds, 'normal-session');
    state = submit(state, '2', ['f(-1)=1-2+3']);

    const restored = parseActiveSession(JSON.stringify(state));
    expect(restored?.groupId).toBe('function');
    expect(restored?.drafts[0].steps).toEqual(['f(-1)=1-2+3']);
    expect(restored?.drafts[0].diagnosis?.matchedPatternId).toBe('negative-linear-term-sign');
    expect(isTrialSession(restored!)).toBe(false);
    expect(trialRenderMode(false, restored!)).toBe('normal');
    expect(trialSubmissionCandidate(restored!, 'S01')).toBeNull();
  });

  it('试用 unknown 保留原始答案和空行，并给出本地可执行的追问', () => {
    const state = submit(
      startSession('trial', ['function-negative-input'], 'trial-unknown'),
      '999',
      ['', '1+2'],
    );
    const draft = state.drafts[0];
    expect(draft.diagnosis?.status).toBe('unknown');
    expect(draft.diagnosis?.source).toBe('rules');
    expect(draft.diagnosis?.probe).toBeTruthy();

    const candidate = trialSubmissionCandidate(state, 'S01');
    expect(candidate?.finalAnswer).toBe('999');
    expect(candidate?.steps).toEqual(['', '1+2']);
  });
});

function jsonResponse(payload: unknown) {
  return { ok: true, json: async () => payload };
}

describe('试用组不触发诊断请求，普通练习保留 AI 兜底', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('四种试用作答的诊断 POST 为 0，健康检查单独计数', async () => {
    const spy = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      if (String(input) === '/api/health') {
        return Promise.resolve(jsonResponse({ ai: true, customKeyReady: false, providers: [] }));
      }
      return Promise.resolve(jsonResponse({
        result: {
          reason: '规则未覆盖的错因',
          evidence: 'AI 补充证据',
          steps: ['重新核对'],
          weakNodeIds: [],
          confidence: 'medium',
        },
      }));
    });
    vi.stubGlobal('fetch', spy);

    const diagnosePosts = () => spy.mock.calls.filter(([input, init]) =>
      String(input) === '/api/diagnose' && (init as RequestInit | undefined)?.method === 'POST').length;

    // 页面初始化的健康检查与作答请求分开断言。
    await checkAiHealth();
    const healthGets = spy.mock.calls.filter(([input, init]) =>
      String(input) === '/api/health' && ((init as RequestInit | undefined)?.method ?? 'GET') === 'GET').length;
    expect(healthGets).toBe(1);
    expect(diagnosePosts()).toBe(0);

    const trialQuestionIds = getPracticeGroup('trial')!.questionIds;
    for (const questionId of trialQuestionIds) {
      const state = submit(startSession('trial', [questionId], `trial-${questionId}`), '999');
      expect(state.drafts[0].diagnosis).toMatchObject({ status: 'unknown', source: 'rules' });
      expect(trialSubmissionCandidate(state, 'S01')).not.toBeNull();

      const question = aiFallbackQuestion(state);
      expect(question).toBeNull();
      if (question) {
        await fetchAiDiagnosis(
          question,
          state.drafts[0].finalAnswer,
          state.drafts[0].steps,
          { mode: 'site' },
        );
      }
    }
    expect(diagnosePosts()).toBe(0);
  });

  it('普通练习的规则 unknown 仍会请求一次 /api/diagnose', async () => {
    const spy = vi.fn().mockResolvedValue(jsonResponse({
      result: {
        reason: '规则未覆盖的错因',
        evidence: 'AI 补充证据',
        steps: ['重新核对'],
        weakNodeIds: [],
        confidence: 'medium',
      },
    }));
    vi.stubGlobal('fetch', spy);

    const state = submit(startSession('set', ['set-union-basic'], 'normal-ai'), '999');
    expect(state.drafts[0].diagnosis).toMatchObject({ status: 'unknown', source: 'rules' });

    const question = aiFallbackQuestion(state);
    expect(question?.id).toBe('set-union-basic');
    await fetchAiDiagnosis(
      question!,
      state.drafts[0].finalAnswer,
      state.drafts[0].steps,
      { mode: 'site' },
    );

    const posts = spy.mock.calls.filter(([input, init]) =>
      String(input) === '/api/diagnose' && (init as RequestInit | undefined)?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.stringify(posts[0][1])).not.toContain('apiKey');
  });

  it('普通练习已有本地待答追问时，不再请求 /api/diagnose', async () => {
    const spy = vi.fn().mockResolvedValue(jsonResponse({ result: {} }));
    vi.stubGlobal('fetch', spy);

    const state = submit(startSession('function', ['function-negative-input'], 'normal-local-probe'), '2');
    expect(state.drafts[0].diagnosis?.probeStageId).toBe('linear-term');

    const question = aiFallbackQuestion(state);
    expect(question).toBeNull();
    if (question) {
      await fetchAiDiagnosis(question, '2', [], { mode: 'site' });
    }

    const posts = spy.mock.calls.filter(([input, init]) =>
      String(input) === '/api/diagnose' && (init as RequestInit | undefined)?.method === 'POST');
    expect(posts).toHaveLength(0);
  });
});

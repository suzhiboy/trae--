import { describe, expect, it } from 'vitest';
import { getPracticeGroup } from '../src/data/practiceGroups.ts';
import { trialSubmissionCandidate } from '../src/hooks/trialSession.ts';
import { initialPracticeState, parseActiveSession, practiceReducer } from '../src/hooks/usePracticeSession.ts';
import { recordTrialSubmission, toTrialCsv } from '../src/services/trialRecords.ts';
import { computeTrialStats, parseTrialCsv } from './trial-stats.mjs';

function startTrial() {
  const group = getPracticeGroup('trial');
  return practiceReducer(initialPracticeState, {
    type: 'START_GROUP',
    groupId: group.id,
    questionIds: group.questionIds,
    sessionId: 'trial-csv-session',
  });
}

function startS2() {
  return practiceReducer(initialPracticeState, {
    type: 'START_GROUP',
    groupId: 'trial',
    questionIds: ['trial-set-union-complement'],
    sessionId: 'trial-s2-session',
  });
}

function writeSteps(state, steps) {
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

function submit(state, finalAnswer, steps) {
  return practiceReducer(
    writeSteps(practiceReducer(state, { type: 'EDIT_ANSWER', value: finalAnswer }), steps),
    { type: 'SUBMIT' },
  );
}

function record(state, records, at = 1) {
  const draft = state.drafts[state.currentIndex];
  return recordTrialSubmission(records, {
    studentId: 'S01',
    sessionId: state.sessionId,
    questionId: draft.questionId,
    finalAnswer: draft.finalAnswer,
    steps: draft.steps,
    diagnosis: draft.diagnosis,
    at,
  }).records;
}

describe('试用 CSV：原始步骤与首错行对齐', () => {
  it('首次提交的第 1 行为空、第 2 行为原句，系统首错行为 2', () => {
    const state = submit(startTrial(), '2', ['', 'f(-1)=1-2+3=2']);
    expect(state.drafts[0].diagnosis.status).toBe('diagnosed');
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBe(1);

    const parsed = parseTrialCsv(toTrialCsv(record(state, [])));
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    const [row] = parsed.rows;
    expect(row.answerId).toBe('A01');
    expect(row.student).toBe('S01');
    expect(row.question).toBe('F1');
    expect(row.finalAnswer).toBe('2');
    expect(row.steps.split('\n')).toEqual(['', 'f(-1)=1-2+3=2']);
    expect(row.systemLine).toBe('2');
    expect(row.status).toBe('diagnosed');
    expect(row.round).toBe('首次');
  });

  it('刷新恢复后修改提交，首次与修改各自保留空行和行号', () => {
    const state = submit(startTrial(), '2', ['', 'f(-1)=1-2+3']);
    const restored = parseActiveSession(JSON.stringify(state));
    expect(restored).not.toBeNull();
    expect(restored.drafts[0].steps).toEqual(['', 'f(-1)=1-2+3']);
    let records = record(restored, []);

    let modified = practiceReducer(restored, {
      type: 'EDIT_STEP',
      index: 1,
      value: 'f(-1)=1+2+3=6',
    });
    modified = practiceReducer(modified, { type: 'EDIT_ANSWER', value: '6' });
    modified = practiceReducer(modified, { type: 'SUBMIT' });
    expect(modified.drafts[0].diagnosis.status).toBe('correct');
    records = record(modified, records, 2);

    const parsed = parseTrialCsv(toTrialCsv(records));
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].round).toBe('首次');
    expect(parsed.rows[0].steps.split('\n')).toEqual(['', 'f(-1)=1-2+3']);
    expect(parsed.rows[0].systemLine).toBe('2');
    expect(parsed.rows[1].round).toBe('修改1');
    expect(parsed.rows[1].steps.split('\n')).toEqual(['', 'f(-1)=1+2+3=6']);
    expect(parsed.rows[1].systemLine).toBe('—');
  });

  it('S2 补集漏列且第 1 行留空时，首错行与原始步骤仍对齐', () => {
    const state = submit(
      startS2(),
      '{5}',
      ['', 'A∪B={1,2,3}', 'U\\{1,2,3}={5}'],
    );
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBe(2);

    const parsed = parseTrialCsv(toTrialCsv(record(state, [])));
    expect(parsed.rows[0].question).toBe('S2');
    expect(parsed.rows[0].steps.split('\n')).toEqual([
      '',
      'A∪B={1,2,3}',
      'U\\{1,2,3}={5}',
    ]);
    expect(parsed.rows[0].systemLine).toBe('3');
    expect(parsed.rows[0].status).toBe('diagnosed');
  });

  it('S2 多等号链错误在诊断和 CSV 中都是第 1 行', () => {
    const state = submit(startS2(), '{4,5}', [
      'A∪B={1,2}={1,2,3}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(state.drafts[0].diagnosis.status).toBe('process-error');
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBe(0);

    const parsed = parseTrialCsv(toTrialCsv(record(state, [])));
    expect(parsed.rows[0].question).toBe('S2');
    expect(parsed.rows[0].steps.split('\n')).toEqual([
      'A∪B={1,2}={1,2,3}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(parsed.rows[0].systemLine).toBe('1');
    expect(parsed.rows[0].status).toBe('process-error');
  });

  it('S2 未定义 C 的草稿在 CSV 中没有已确认首错行', () => {
    const state = submit(startS2(), '{4,5}', ['U\\(A∪B)=C={4,5}']);
    expect(state.drafts[0].diagnosis.status).toBe('unknown');
    expect(state.drafts[0].diagnosis.isCorrect).toBe(true);
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBeNull();

    const parsed = parseTrialCsv(toTrialCsv(record(state, [])));
    expect(parsed.rows[0].question).toBe('S2');
    expect(parsed.rows[0].status).toBe('unknown');
    expect(parsed.rows[0].systemLine).toBe('—');
    expect(parsed.rows[0].steps).toBe('U\\(A∪B)=C={4,5}');
  });

  it('S2 辅助计算漏列 5 在 CSV 中指向第 1 行，且不套用交集错因模式', () => {
    const state = submit(startS2(), '{4,5}', [
      'U\\(A∩B)={1,3,4}',
      'A∪B={1,2,3}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(state.drafts[0].diagnosis.status).toBe('process-error');
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBe(0);
    expect(state.drafts[0].diagnosis.matchedPatternId).toBeNull();

    const records = record(state, []);
    expect(records[0].submissions[0].matchedPatternId).toBeNull();
    const parsed = parseTrialCsv(toTrialCsv(records));
    expect(parsed.rows[0].systemLine).toBe('1');
    expect(parsed.rows[0].status).toBe('process-error');
    expect(parsed.rows[0].steps.split('\n')).toEqual([
      'U\\(A∩B)={1,3,4}',
      'A∪B={1,2,3}',
      'U\\(A∪B)={4,5}',
    ]);
  });

  it('S2 直接抄写题干集合后，整题正确且 CSV 不生成首错行', () => {
    const state = submit(startS2(), '{4,5}', [
      'A={1,2}',
      'B={2,3}',
      'U={1,2,3,4,5}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(state.drafts[0].diagnosis.status).toBe('correct');
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBeNull();

    const parsed = parseTrialCsv(toTrialCsv(record(state, [])));
    expect(parsed.rows[0].steps.split('\n')).toEqual([
      'A={1,2}',
      'B={2,3}',
      'U={1,2,3,4,5}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(parsed.rows[0].status).toBe('correct');
    expect(parsed.rows[0].systemLine).toBe('—');
  });

  it('S2 抄错题干集合 A 时，CSV 首错行指向第 1 行并保留原句', () => {
    const state = submit(startS2(), '{4,5}', [
      'A={1,3}',
      'B={2,3}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(state.drafts[0].diagnosis.status).toBe('process-error');
    expect(state.drafts[0].diagnosis.firstWrongStepIndex).toBe(0);
    expect(state.drafts[0].diagnosis.stepQuote).toBe('A={1,3}');

    const parsed = parseTrialCsv(toTrialCsv(record(state, [])));
    expect(parsed.rows[0].steps.split('\n')).toEqual([
      'A={1,3}',
      'B={2,3}',
      'U\\(A∪B)={4,5}',
    ]);
    expect(parsed.rows[0].status).toBe('process-error');
    expect(parsed.rows[0].systemLine).toBe('1');
  });

  it('S2 辅助计算补全后，修改轮次不再保留旧首错行', () => {
    let state = submit(startS2(), '{4,5}', [
      'U\\(A∩B)={1,3,4}',
      'A∪B={1,2,3}',
      'U\\(A∪B)={4,5}',
    ]);
    let records = record(state, []);

    state = practiceReducer(state, { type: 'EDIT_STEP', index: 0, value: 'U\\(A∩B)={1,3,4,5}' });
    state = practiceReducer(state, { type: 'SUBMIT' });
    expect(state.drafts[0].diagnosis.status).toBe('correct');
    records = record(state, records, 2);

    const parsed = parseTrialCsv(toTrialCsv(records));
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].round).toBe('首次');
    expect(parsed.rows[0].systemLine).toBe('1');
    expect(parsed.rows[1].round).toBe('修改1');
    expect(parsed.rows[1].status).toBe('correct');
    expect(parsed.rows[1].systemLine).toBe('—');
  });

  it('旧记录已经丢失空行时保持缺失，不推测补造原文', () => {
    const records = record(submit(startTrial(), '2', ['', 'f(-1)=1-2+3=2']), []);
    const legacy = [{
      ...records[0],
      submissions: [{ ...records[0].submissions[0], steps: ['f(-1)=1-2+3=2'] }],
    }];

    const parsed = parseTrialCsv(toTrialCsv(legacy));
    expect(parsed.rows[0].steps.split('\n')).toEqual(['f(-1)=1-2+3=2']);
  });

  it('追问补答只追加独立行：A01 首次仍是 2、空草稿、unknown，统计分母不增加', () => {
    let state = submit(startTrial(), '2', []);
    expect(state.drafts[0].diagnosis.status).toBe('unknown');
    expect(state.drafts[0].diagnosis.probeStageId).toBe('linear-term');

    const firstCandidate = trialSubmissionCandidate(state, 'S01');
    expect(firstCandidate).not.toBeNull();
    let records = recordTrialSubmission([], firstCandidate).records;
    const before = parseTrialCsv(toTrialCsv(records));

    state = practiceReducer(state, { type: 'ANSWER_PROBE', text: '-2×(-1)=-2' });
    expect(state.drafts[0].diagnosis.status).toBe('diagnosed');
    expect(state.drafts[0].diagnosis.matchedPatternId).toBe('negative-linear-term-sign');

    const probeCandidate = trialSubmissionCandidate(state, 'S01');
    expect(probeCandidate.probes.map((reply) => reply.text)).toEqual(['-2×(-1)=-2']);
    records = recordTrialSubmission(records, probeCandidate).records;
    const after = parseTrialCsv(toTrialCsv(records));

    // 补答前后导出的 A01 首次行完全一致。
    expect(after.rows[0]).toMatchObject({
      answerId: 'A01',
      student: 'S01',
      question: 'F1',
      finalAnswer: '2',
      steps: '',
      status: before.rows[0].status,
      systemLine: before.rows[0].systemLine,
      round: '首次',
    });
    expect(before.rows[0].status).toBe('unknown');
    expect(records[0].submissions).toHaveLength(1);
    expect(records[0].submissions[0]).toMatchObject({ finalAnswer: '2', steps: [''], status: 'unknown' });

    // 补答原句和新结论另起一行，仍关联同一个作答编号。
    const probeRow = after.rows.find((row) => row.round === '补答1');
    expect(probeRow).toMatchObject({
      answerId: 'A01',
      student: 'S01',
      question: 'F1',
      steps: '-2×(-1)=-2',
      status: 'diagnosed',
      systemLine: '—',
    });

    // 补答不是修改提交，也不是新的首次样本。
    const stats = computeTrialStats(after.rows);
    expect(stats.firstRows).toBe(1);
    expect(stats.modified).toBe(0);
    expect(stats.probeRows).toBe(1);

    // 刷新恢复后补答仍属于同一作答编号，重复记录不会新增行。
    const restored = parseActiveSession(JSON.stringify(state));
    const restoredCandidate = trialSubmissionCandidate(restored, 'S01');
    expect(restoredCandidate.probes.map((reply) => reply.text)).toEqual(['-2×(-1)=-2']);
    records = recordTrialSubmission(records, restoredCandidate).records;
    expect(records[0].probes).toHaveLength(1);

    // 只有修改原答案或草稿并重新提交，才进入“修改1”轮次；首次快照保持 unknown。
    let modified = practiceReducer(state, { type: 'EDIT_ANSWER', value: '6' });
    modified = practiceReducer(modified, { type: 'EDIT_STEP', index: 0, value: 'f(-1)=1+2+3=6' });
    modified = practiceReducer(modified, { type: 'SUBMIT' });
    records = recordTrialSubmission(records, trialSubmissionCandidate(modified, 'S01')).records;

    expect(records[0].submissions).toHaveLength(2);
    expect(records[0].submissions[0]).toMatchObject({ finalAnswer: '2', status: 'unknown' });
    expect(records[0].submissions[1]).toMatchObject({ finalAnswer: '6', status: 'correct' });
    expect(records[0].probes).toHaveLength(1);

    const finalRows = parseTrialCsv(toTrialCsv(records));
    expect(finalRows.rows.filter((row) => row.round === '首次')).toHaveLength(1);
    expect(finalRows.rows.filter((row) => row.round === '修改1')).toHaveLength(1);
    expect(finalRows.rows.filter((row) => row.round === '补答1')).toHaveLength(1);
    const finalStats = computeTrialStats(finalRows.rows);
    expect(finalStats.firstRows).toBe(1);
    expect(finalStats.modified).toBe(1);
    expect(finalStats.probeRows).toBe(1);
  });
});

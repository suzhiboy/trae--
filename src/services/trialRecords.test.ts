import { describe, expect, it } from 'vitest';
import { diagnoseAttempt } from '../engine/attempt';
import {
  nextAnswerId,
  recordTrialSubmission,
  recordTrialVariantFirstChoice,
  summarizeTrialRecords,
  toTrialCsv,
  TRIAL_CSV_HEADERS,
  type TrialAnswerRecord,
} from './trialRecords';

function submit(
  records: TrialAnswerRecord[],
  input: {
    finalAnswer: string;
    steps: string[];
    at: number;
    sessionId?: string;
    questionId?: string;
  },
): TrialAnswerRecord[] {
  const sessionId = input.sessionId ?? 'session-1';
  const questionId = input.questionId ?? 'trial-function-transfer';
  const diagnosis = diagnoseAttempt({
    questionId,
    finalAnswer: input.finalAnswer,
    steps: input.steps,
  });
  return recordTrialSubmission(records, {
    studentId: 'S01',
    sessionId,
    questionId,
    finalAnswer: input.finalAnswer,
    steps: input.steps,
    diagnosis,
    at: input.at,
  }).records;
}

describe('试用作答编号与提交记录', () => {
  it('首次提交从 A01 起，并按已有最大编号继续', () => {
    let records: TrialAnswerRecord[] = [];
    records = submit(records, { finalAnswer: '-3', steps: ['g(-2)=4-8+1'], at: 1 });
    expect(records[0].answerId).toBe('A01');
    expect(records[0].questionLabel).toBe('F2');
    expect(nextAnswerId(records)).toBe('A02');

    records = submit(records, {
      finalAnswer: '{4,5}',
      steps: ['A∪B={1,2,3}', 'U\\(A∪B)={4,5}'],
      at: 2,
      questionId: 'trial-set-union-complement',
    });
    expect(records[1].answerId).toBe('A02');
    expect(nextAnswerId(records)).toBe('A03');
  });

  it('同一题修改后重新提交追加为修改轮次，不重复分配编号', () => {
    let records = submit(recordsWithFirst(), {
      finalAnswer: '13',
      steps: ['g(-2)=4+8+1=13'],
      at: 2,
    });
    expect(records).toHaveLength(1);
    expect(records[0].answerId).toBe('A01');
    expect(records[0].submissions).toHaveLength(2);
    expect(records[0].submissions[0].status).toBe('diagnosed');
    expect(records[0].submissions[1].status).toBe('correct');
  });

  it('完全相同的重复提交不会写入重复快照', () => {
    let records = submit([], { finalAnswer: '-3', steps: ['g(-2)=4-8+1'], at: 1 });
    records = submit(records, { finalAnswer: '-3', steps: ['g(-2)=4-8+1'], at: 2 });
    expect(records[0].submissions).toHaveLength(1);
  });

  it('同一份输入补充 AI 结论时更新系统结果，不误记为修改提交', () => {
    const first = diagnoseAttempt({
      questionId: 'trial-function-transfer',
      finalAnswer: '-3',
      steps: ['g(-2)=4-8+1'],
    });
    let records = recordTrialSubmission([], {
      studentId: 'S01',
      sessionId: 'session-1',
      questionId: 'trial-function-transfer',
      finalAnswer: '-3',
      steps: ['g(-2)=4-8+1'],
      diagnosis: first,
      at: 1,
    }).records;
    expect(records[0].submissions[0].status).toBe('diagnosed');

    records = recordTrialSubmission(records, {
      studentId: 'S01',
      sessionId: 'session-1',
      questionId: 'trial-function-transfer',
      finalAnswer: '-3',
      steps: ['g(-2)=4-8+1'],
      diagnosis: { ...first, status: 'unknown', matchedPatternId: null },
      at: 2,
    }).records;
    expect(records[0].submissions).toHaveLength(1);
    expect(records[0].submissions[0].status).toBe('unknown');
  });

  it('只记录变式的第一次选择', () => {
    let records = submit([], { finalAnswer: '-3', steps: ['g(-2)=4-8+1'], at: 1 });
    records = recordTrialVariantFirstChoice(records, {
      sessionId: 'session-1',
      questionId: 'trial-function-transfer',
      optionId: 'a',
      optionText: '0',
      correct: false,
      at: 2,
    });
    records = recordTrialVariantFirstChoice(records, {
      sessionId: 'session-1',
      questionId: 'trial-function-transfer',
      optionId: 'b',
      optionText: '12',
      correct: true,
      at: 3,
    });
    expect(records[0].variantFirstChoice).toMatchObject({
      optionId: 'a',
      correct: false,
    });
  });
});

function recordsWithFirst(): TrialAnswerRecord[] {
  return submit([], { finalAnswer: '-3', steps: ['g(-2)=4-8+1'], at: 1 });
}

describe('试用 CSV 导出', () => {
  it('前 13 列为 4.2 字段，末列为提交轮次，老师列留空', () => {
    let records = recordsWithFirst();
    records = submit(records, { finalAnswer: '13', steps: ['g(-2)=4+8+1=13'], at: 2 });
    records = recordTrialVariantFirstChoice(records, {
      sessionId: 'session-1',
      questionId: 'trial-function-transfer',
      optionId: 'b',
      optionText: '12',
      correct: true,
      at: 3,
    });

    const csv = toTrialCsv(records);
    const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(TRIAL_CSV_HEADERS).toHaveLength(14);
    expect(lines[0].split(',')).toHaveLength(14);

    const first = lines[1].split(',');
    expect(first[0]).toBe('A01');
    expect(first[1]).toBe('S01');
    expect(first[2]).toBe('F2');
    expect(first[5]).toBe('diagnosed');
    expect(first[6]).toBe('1');
    expect(first[7]).toBe('');
    expect(first[8]).toBe('');
    expect(first[9]).toBe('');
    expect(first[10]).toBe('');
    expect(first[11]).toBe('B 12');
    expect(first[12]).toBe('是');
    expect(first[13]).toBe('首次');

    const second = lines[2].split(',');
    expect(second[0]).toBe('A01');
    expect(second[5]).toBe('correct');
    expect(second[11]).toBe('');
    expect(second[12]).toBe('');
    expect(second[13]).toBe('修改1');
  });

  it('多行步骤、引号和逗号按 CSV 规则转义', () => {
    const records = submit([], {
      finalAnswer: '{4,5}',
      steps: ['A∪B={1,2,3}', 'U\\(A∪B)={4,5}', '备注："跳过"这一步'],
      at: 1,
      questionId: 'trial-set-union-complement',
    });
    const csv = toTrialCsv(records);
    expect(csv).toContain('"A∪B={1,2,3}\nU\\(A∪B)={4,5}\n备注：""跳过""这一步"');
  });

  it('汇总只统计真实记录，不生成虚构学生', () => {
    const records = submit([], { finalAnswer: '-3', steps: ['g(-2)=4-8+1'], at: 1 });
    const summary = summarizeTrialRecords(records);
    expect(summary.answers).toBe(1);
    expect(summary.modifiedAnswers).toBe(0);
    expect(summary.variants).toBe(0);
    expect(summary.byStudent.S01).toBe(1);
    expect(summary.byStudent.S02).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  computeTrialStats,
  parseCsvTable,
  parseLineNumber,
  parseTrialCsv,
  renderMarkdown,
} from './trial-stats.mjs';

const header = [
  '作答编号', '学生', '题号', '最终答案', '学生步骤（原样）', '系统状态',
  '系统首错行', '老师首错行', '是否一致', '老师判定整题正确', '系统是否误报',
  '变式首次选择', '首次独立答对', '提交轮次',
].join(',');

function line(cells) {
  return cells.map((cell) => {
    const text = String(cell);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(',');
}

const sample = `\uFEFF${[
  header,
  line(['A01', 'S01', 'F1', '2', 'f(-1)=1-2+3=2', 'diagnosed', '1', '1', '', '', '', 'C 13', '是', '首次']),
  line(['A01', 'S01', 'F1', '6', 'f(-1)=1+2+3=6', 'correct', '—', '1', '', '', '', '', '', '修改1']),
  line(['A02', 'S01', 'S1', '{1,2,5,6}', 'A∩B={3,4}\nU\\(A∩B)={1,2,5,6}', 'correct', '—', '整题正确', '', '是', '', '', '', '首次']),
  line(['A03', 'S02', 'S2', '{1,2,3}', 'A∪B={1,2,3}', 'diagnosed', '—', '漏步', '', '', '', '', '', '首次']),
  line(['A04', 'S02', 'F2', '5', 'g(-2)=-4+8+1', 'process-error', '1', '3', '', '否', '', 'B 12', '否', '首次']),
  line(['A05', 'S03', 'F1', '2', 'f(-1)=1-2+3', 'diagnosed', '1', '1', '', '是', '', '', '', '首次']),
].join('\r\n')}\r\n`;

describe('trial-stats CSV 解析', () => {
  it('解析 BOM、CRLF、引号和多行步骤', () => {
    const table = parseCsvTable(sample);
    expect(table).toHaveLength(7);
    expect(table[3][4]).toContain('\n');
    const parsed = parseTrialCsv(sample);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[2].steps).toContain('U\\(A∩B)');
  });

  it('识别行号、漏步、整题正确和无法定位', () => {
    expect(parseLineNumber('第 2 行')).toEqual({ kind: 'line', line: 2 });
    expect(parseLineNumber('L3')).toEqual({ kind: 'line', line: 3 });
    expect(parseLineNumber('漏步')).toEqual({ kind: 'omission', line: null });
    expect(parseLineNumber('整题正确')).toEqual({ kind: 'correct', line: null });
    expect(parseLineNumber('—')).toEqual({ kind: 'none', line: null });
    expect(parseLineNumber('')).toEqual({ kind: 'blank', line: null });
  });

  it('老师明确标出第 N 行时，备注里的“漏”和其他数字不改变行号判定', () => {
    expect(parseLineNumber('第2行漏了元素')).toEqual({ kind: 'line', line: 2 });
    expect(parseLineNumber('第 2 行：漏列元素 4')).toEqual({ kind: 'line', line: 2 });
    expect(parseLineNumber('无法定位，可能在第2行或第3行')).toEqual({ kind: 'none', line: null });
  });
});

describe('trial-stats 三项指标', () => {
  it('只统计首次提交，并分别计算三个指标', () => {
    const parsed = parseTrialCsv(sample);
    const stats = computeTrialStats(parsed.rows);

    expect(stats.totalRows).toBe(6);
    expect(stats.firstRows).toBe(5);
    expect(stats.modified).toBe(1);
    expect(stats.students).toBe(3);

    expect(stats.firstLine.denominator).toBe(2);
    expect(stats.firstLine.numerator).toBe(1);
    expect(stats.firstLine.omissionSamples).toBe(1);
    expect(stats.firstLine.omissionCorrect).toBe(1);

    expect(stats.falsePositive.denominator).toBe(2);
    expect(stats.falsePositive.numerator).toBe(1);

    expect(stats.variant.studentsAttempted).toBe(2);
    expect(stats.variant.studentsCorrect).toBe(1);
    expect(stats.variant.answersAttempted).toBe(2);
    expect(stats.variant.answersCorrect).toBe(1);
  });

  it('老师标出具体行号时计入首错行分母，即使备注里出现“漏”', () => {
    const csv = `\uFEFF${[
      header,
      line(['A01', 'S01', 'S2', '{4,5}', 'A∪B={1,2,3}', 'diagnosed', '3', '第2行漏了元素', '', '', '', '', '', '首次']),
      line(['A02', 'S02', 'S2', '{4,5}', 'A∪B={1,2,3}', 'process-error', '2', '第 2 行：漏列元素 4', '', '', '', '', '', '首次']),
      line(['A03', 'S03', 'S2', '{4,5}', 'A∪B={1,2,3}', 'diagnosed', '', '漏步', '', '', '', '', '', '首次']),
    ].join('\r\n')}\r\n`;
    const stats = computeTrialStats(parseTrialCsv(csv).rows);

    expect(stats.firstLine.denominator).toBe(2);
    expect(stats.firstLine.numerator).toBe(1);
    expect(stats.firstLine.rate).toBe('50.0%');
    expect(stats.firstLine.omissionSamples).toBe(1);
    expect(stats.firstLine.omissionCorrect).toBe(1);
  });

  it('分母为 0 时显示无样本，不补默认值', () => {
    const parsed = parseTrialCsv(`${header}\r\n`);
    const stats = computeTrialStats(parsed.rows);
    const markdown = renderMarkdown(stats, 'empty.csv');
    expect(stats.firstLine.rate).toBe('无样本');
    expect(stats.falsePositive.rate).toBe('无样本');
    expect(stats.variant.rate).toBe('无样本');
    expect(markdown).toContain('无样本');
    expect(markdown).not.toContain('100.0%');
  });

  it('缺少表头时明确报错', () => {
    const parsed = parseTrialCsv('foo,bar\r\n1,2\r\n');
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors[0]).toContain('表头');
  });
});

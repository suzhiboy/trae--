import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/**
 * 读取老师填好的试用 CSV，按试用方案第 5 节计算三项指标。
 * 只使用真实数据；分母为 0 时输出「无样本」，不补任何默认值。
 */

export const HEADERS = {
  answerId: ['作答编号', 'answerid'],
  student: ['学生', '学生编号', 'student', 'studentid'],
  question: ['题号', 'question', 'questionid'],
  finalAnswer: ['最终答案', 'finalanswer'],
  steps: ['学生步骤（原样）', '学生步骤(原样)', '步骤', 'steps'],
  status: ['系统状态', 'status'],
  systemLine: ['系统首错行', 'systemfirstwrongline', 'systemline'],
  teacherLine: ['老师首错行', 'teacherfirstwrongline', 'teacherline'],
  consistent: ['是否一致', 'consistent'],
  teacherCorrect: ['老师判定整题正确', 'teachercorrect'],
  systemMisreport: ['系统是否误报', 'systemmisreport'],
  variantChoice: ['变式首次选择', 'variantfirstchoice'],
  variantIndependent: ['首次独立答对', 'independentfirstcorrect'],
  round: ['提交轮次', 'round', 'submissionround'],
};

export const METRIC_NAMES = {
  firstLine: '首错行一致率',
  falsePositive: '正确解法误报率',
  variant: '变式首次独立答对率',
};

const statuses = new Set(['correct', 'diagnosed', 'process-error', 'unknown']);
const correctWords = new Set(['是', '正确', '对', 'true', '1', 'yes', 'y', '√']);
const wrongWords = new Set(['否', '错误', '错', 'false', '0', 'no', 'n', '×']);

function normalizeHeader(value) {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

export function parseCsvTable(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = String(text ?? '').replace(/^\uFEFF/, '');

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

export function buildHeaderMap(cells) {
  const normalized = cells.map(normalizeHeader);
  const map = {};
  for (const [key, aliases] of Object.entries(HEADERS)) {
    const index = normalized.findIndex((cell) => aliases.some((alias) => normalizeHeader(alias) === cell));
    if (index !== -1) map[key] = index;
  }
  return map;
}

export function parseTrialCsv(text) {
  const table = parseCsvTable(text);
  if (table.length === 0) {
    return { rows: [], errors: ['CSV 没有内容。'] };
  }
  const map = buildHeaderMap(table[0]);
  if (map.answerId === undefined && map.student === undefined) {
    return { rows: [], errors: ['表头缺少「作答编号」或「学生」，无法按试用方案统计。'] };
  }
  const cell = (cells, key) => {
    const index = map[key];
    return index === undefined ? '' : (cells[index] ?? '').trim();
  };
  // 步骤按原样读取：保留行序和空行，才能和页面及「系统首错行」使用同一套行号。
  const rawCell = (cells, key) => {
    const index = map[key];
    return index === undefined ? '' : (cells[index] ?? '').replace(/\r\n/g, '\n');
  };
  const rows = table.slice(1).map((cells, index) => ({
    line: index + 2,
    answerId: cell(cells, 'answerId'),
    student: cell(cells, 'student'),
    question: cell(cells, 'question'),
    finalAnswer: cell(cells, 'finalAnswer'),
    steps: rawCell(cells, 'steps'),
    status: cell(cells, 'status'),
    systemLine: cell(cells, 'systemLine'),
    teacherLine: cell(cells, 'teacherLine'),
    consistent: cell(cells, 'consistent'),
    teacherCorrect: cell(cells, 'teacherCorrect'),
    systemMisreport: cell(cells, 'systemMisreport'),
    variantChoice: cell(cells, 'variantChoice'),
    variantIndependent: cell(cells, 'variantIndependent'),
    round: cell(cells, 'round'),
  }));
  return { rows, errors: [] };
}

function isTruthy(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return correctWords.has(normalized);
}

function isFalsy(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return wrongWords.has(normalized);
}

export function parseLineNumber(value) {
  const text = String(value ?? '').trim();
  if (!text) return { kind: 'blank', line: null };

  // 老师明确写出“第 N 行”时先按行号处理：备注里的“漏”只描述错误类型，
  // 不能把已定位到具体行的样本改判为漏步；“漏列元素 4”里的 4 不是行号。
  const markedLines = [...text.matchAll(/第\s*(\d+)\s*行/g)]
    .map((match) => Number(match[1]))
    .filter((line) => line >= 1);
  if (/无法定位|无法判定/.test(text) || markedLines.length > 1) {
    return { kind: 'none', line: null };
  }
  if (markedLines.length === 1) {
    return { kind: 'line', line: markedLines[0] };
  }

  const normalized = text
    .replace(/^第\s*/, '')
    .replace(/\s*行$/, '')
    .replace(/^l\s*/i, '')
    .replace(/\s+/g, '');
  if (/^\d+$/.test(normalized)) {
    const line = Number(normalized);
    return line >= 1 ? { kind: 'line', line } : { kind: 'other', line: null };
  }
  if (/漏|中间结果|未完成|还差最后/.test(text)) return { kind: 'omission', line: null };
  if (/整题正确|全对|答案正确/.test(text)) return { kind: 'correct', line: null };
  if (/^(—|-|–|无|\/)$/.test(text)) return { kind: 'none', line: null };
  return { kind: 'other', line: null };
}

function isProbeRound(round) {
  // 追问补答单独成行，只作为诊断依据；它既不是首次样本，也不是学生修改答案。
  return /^补答\d+$/.test(String(round ?? '').trim());
}

function firstSubmissionRows(rows) {
  const hasRound = rows.some((row) => row.round !== '');
  if (hasRound) {
    return {
      rows: rows.filter((row) => row.round === '' || row.round === '首次'),
      modified: rows.filter((row) => row.round !== '' && row.round !== '首次' && !isProbeRound(row.round)).length,
      probes: rows.filter((row) => isProbeRound(row.round)).length,
    };
  }
  const seen = new Set();
  const first = [];
  let modified = 0;
  for (const row of rows) {
    const key = row.answerId || `${row.student}|${row.question}|${row.answerId}`;
    if (seen.has(key)) {
      modified += 1;
      continue;
    }
    seen.add(key);
    first.push(row);
  }
  return { rows: first, modified, probes: 0 };
}

function rate(numerator, denominator) {
  return denominator === 0 ? '无样本' : `${((numerator / denominator) * 100).toFixed(1)}%`;
}

export function computeTrialStats(parsedRows) {
  const { rows: firstRows, modified, probes } = firstSubmissionRows(parsedRows);
  const firstLine = { numerator: 0, denominator: 0, omissionCorrect: 0, omissionSamples: 0, unjudged: 0 };
  const falsePositive = { numerator: 0, denominator: 0, unjudged: 0 };
  const variantAttempted = new Set();
  const variantCorrectStudents = new Set();
  let variantAnswerAttempts = 0;
  let variantAnswerCorrect = 0;
  const students = new Set();
  const warnings = [];

  for (const row of firstRows) {
    if (row.student) students.add(row.student);
    if (row.status && !statuses.has(row.status)) {
      warnings.push(`第 ${row.line} 行系统状态「${row.status}」不在 correct/diagnosed/process-error/unknown 中。`);
    }

    const teacher = parseLineNumber(row.teacherLine);
    const system = parseLineNumber(row.systemLine);
    const teacherSaysCorrect = isTruthy(row.teacherCorrect) || teacher.kind === 'correct';

    if (teacherSaysCorrect) {
      falsePositive.denominator += 1;
      if (row.status === 'diagnosed' || row.status === 'process-error') {
        falsePositive.numerator += 1;
      }
    } else if (!isFalsy(row.teacherCorrect) && !row.teacherCorrect) {
      falsePositive.unjudged += 1;
    }

    if (teacherSaysCorrect) {
      // 整题正确的样本不进入首错行分母。
    } else if (teacher.kind === 'line') {
      firstLine.denominator += 1;
      if (system.kind === 'line' && system.line === teacher.line) {
        firstLine.numerator += 1;
      }
    } else if (teacher.kind === 'omission') {
      firstLine.omissionSamples += 1;
      if ((row.status === 'diagnosed' || row.status === 'process-error') && system.kind !== 'line') {
        firstLine.omissionCorrect += 1;
      }
    } else {
      firstLine.unjudged += 1;
    }

    const attempted = Boolean(row.variantChoice && row.variantChoice !== '—' && row.variantChoice !== '未做')
      || Boolean(row.variantIndependent && row.variantIndependent !== '—' && row.variantIndependent !== '未做');
    if (attempted && row.student) {
      variantAttempted.add(row.student);
      variantAnswerAttempts += 1;
    }
    if (isTruthy(row.variantIndependent) && row.student) {
      variantCorrectStudents.add(row.student);
      variantAnswerCorrect += 1;
    }
  }

  return {
    totalRows: parsedRows.length,
    firstRows: firstRows.length,
    modified,
    probeRows: probes,
    students: students.size,
    firstLine: {
      ...firstLine,
      rate: rate(firstLine.numerator, firstLine.denominator),
      omissionRate: rate(firstLine.omissionCorrect, firstLine.omissionSamples),
    },
    falsePositive: {
      ...falsePositive,
      rate: rate(falsePositive.numerator, falsePositive.denominator),
    },
    variant: {
      studentsAttempted: variantAttempted.size,
      studentsCorrect: variantCorrectStudents.size,
      rate: rate(variantCorrectStudents.size, variantAttempted.size),
      answersAttempted: variantAnswerAttempts,
      answersCorrect: variantAnswerCorrect,
      answerRate: rate(variantAnswerCorrect, variantAnswerAttempts),
    },
    warnings: [...new Set(warnings)],
  };
}

export function renderMarkdown(stats, source = '') {
  const lines = [
    '# 试用统计',
    '',
    source ? `数据文件：\`${source}\`` : '数据文件：未命名',
    '',
    `总数据行：${stats.totalRows}；首次提交：${stats.firstRows}；修改后提交：${stats.modified}；补答行：${stats.probeRows}；学生数：${stats.students}`,
    '',
    '| 指标 | 分子 | 分母 | 结果 |',
    '|---|---:|---:|---|',
    `| ${METRIC_NAMES.firstLine} | ${stats.firstLine.numerator} | ${stats.firstLine.denominator} | ${stats.firstLine.rate} |`,
    `| ${METRIC_NAMES.falsePositive} | ${stats.falsePositive.numerator} | ${stats.falsePositive.denominator} | ${stats.falsePositive.rate} |`,
    `| ${METRIC_NAMES.variant}（学生级） | ${stats.variant.studentsCorrect} | ${stats.variant.studentsAttempted} | ${stats.variant.rate} |`,
    '',
    '补充口径：',
    '',
    `- 漏步提示正确：${stats.firstLine.omissionCorrect} / ${stats.firstLine.omissionSamples}（${stats.firstLine.omissionRate}）；这类样本不计入首错行一致率。`,
    `- 首错行无法判定：${stats.firstLine.unjudged} 行；误报率无法判定：${stats.falsePositive.unjudged} 行。`,
    `- 变式作答级：首次独立答对 ${stats.variant.answersCorrect} / 尝试 ${stats.variant.answersAttempted}（${stats.variant.answerRate}）。`,
    '- 修改后提交只计入「修改后提交」数量，不重复进入三项指标。',
    '- 分母为 0 时显示「无样本」；脚本不会补默认值或推测缺失结果。',
  ];
  if (stats.warnings.length > 0) {
    lines.push('', '数据提醒：', '', ...stats.warnings.map((warning) => `- ${warning}`));
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node scripts/trial-stats.mjs <老师填好的试用 CSV>');
    process.exitCode = 1;
    return;
  }
  try {
    const text = await readFile(file, 'utf8');
    const parsed = parseTrialCsv(text);
    if (parsed.errors.length > 0) {
      console.error(parsed.errors.join('\n'));
      process.exitCode = 1;
      return;
    }
    const stats = computeTrialStats(parsed.rows);
    process.stdout.write(renderMarkdown(stats, file));
  } catch (error) {
    console.error(`读取 CSV 失败：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (entry === import.meta.url) {
  await main();
}

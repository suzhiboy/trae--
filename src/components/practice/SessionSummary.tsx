import { lazy, Suspense, useState } from 'react';
import { Check, Clipboard, RotateCcw } from 'lucide-react';
import { knowledgeNodes } from '../../data/knowledge';
import { stemLatex } from '../../data/highSchool';
import { findAnyQuestion } from '../../data/trial';
import { resolveProbeReplies } from '../../engine/probe';
import { rowsFromSessionReport } from '../../engine/teacher';
import type { PracticeAttempt, ProbeReply, SessionReport } from '../../types';
import LearningPath from '../LearningPath';
import { MixedMath } from '../MathTex';
import CsvExportBar from '../report/CsvExportBar';

// 知识图谱依赖 @xyflow/react，只在打开报告后加载。
const KnowledgeGraph = lazy(() => import('../KnowledgeGraph'));

const attemptStatus = {
  correct: '答案正确',
  diagnosed: '已诊断典型错误',
  'process-error': '最终答案正确，但过程有错',
  unknown: '证据不足',
} as const;

const probeVerdictLabel: Record<ProbeReply['verdict'], string> = {
  correct: '本次算对',
  error: '本次有证据出错',
  unclear: '无法复算，保留原话',
  declined: '暂时不会',
};

/** 明细里同时保留最终答案与过程状态，避免把“答案对”误读成整题通过。 */
function attemptStatusText(attempt: PracticeAttempt): string {
  if (attempt.kind !== 'answered' || !attempt.diagnosis) return '未生成诊断';
  if (attempt.diagnosis.status === 'process-error') return '最终答案正确，但过程有错';
  if (attempt.diagnosis.status === 'unknown' && attempt.diagnosis.isCorrect) {
    return '最终答案正确，但过程尚未核验';
  }
  return attemptStatus[attempt.diagnosis.status];
}

function verificationText(attempt: PracticeAttempt): string {
  if (attempt.kind !== 'answered') return '未生成变式';
  if (attempt.verification === 'corrected') {
    return attempt.variantAttempts <= 1
      ? '本次变式答对（首次作答）'
      : `本次变式答对（第 ${attempt.variantAttempts} 次尝试）`;
  }
  if (attempt.verification === 'needs-review') {
    return attempt.variantAttempts <= 1
      ? '仍需复习（首次作答）'
      : `仍需复习（第 ${attempt.variantAttempts} 次尝试）`;
  }
  if (attempt.verification === 'pending') return '未完成变式';
  return '无需变式';
}

function attemptReplies(attempt: PracticeAttempt): ProbeReply[] {
  return attempt.probeReplies?.length
    ? resolveProbeReplies(attempt.questionId, attempt.probeReplies)
    : [];
}

/**
 * 页面和纯文本报告共用同一套标签：只有确实保存了首次快照才写“首次作答”。
 * 旧记录没有 submissions 时，当前保存的答案可能已经是末次作答，不能冒充首次。
 */
function savedAnswer(attempt: PracticeAttempt): {
  label: '首次作答' | '已保存的作答';
  finalAnswer: string;
  steps: string;
} {
  const first = attempt.submissions?.[0];
  if (!first) {
    return {
      label: '已保存的作答',
      finalAnswer: attempt.finalAnswer,
      steps: attempt.steps.filter((step) => step.trim()).join(' → '),
    };
  }
  return {
    label: '首次作答',
    finalAnswer: first.finalAnswer,
    steps: first.steps.filter((step) => step.trim()).join(' → '),
  };
}

function variantChoiceText(attempt: PracticeAttempt): string {
  const choices = attempt.variantChoices ?? [];
  if (choices.length === 0) return verificationText(attempt);
  return choices
    .map((choice, index) => `第 ${index + 1} 次选择 ${choice.optionId.toUpperCase()}（${choice.correct ? '答对' : '答错'}）`)
    .join('；');
}

export function buildPlainTextReport(report: SessionReport, groupTitle: string): string {
  const weakLabels = report.weakNodeIds.map((id) => knowledgeNodes.find((node) => node.id === id)?.label ?? id);
  const pathLabels = report.learningPathIds.map((id) => knowledgeNodes.find((node) => node.id === id)?.label ?? id);
  const unanswered = report.attempts.filter((attempt) => attempt.kind === 'unanswered').length;
  const lines = [
    'KNOWLEDGE DETECTIVE / 练习报告',
    `题组：${groupTitle}`,
    `总题数：${report.total}；实际作答：${report.answered}；整题通过：${report.correct} / ${report.answered}；整题通过率：${Math.round(report.accuracy)}%`,
    '口径：整题通过率 = 整题通过数 ÷ 已作答数；跳过和“我不会”不计入分母。',
    `典型错误：${report.diagnosed}；过程需检查：${report.processError}；证据不足：${report.unknown}；跳过：${report.skipped}；我不会：${unanswered}`,
    `变式首次答对：${report.attempts.filter((attempt) => attempt.verification === 'corrected' && attempt.variantAttempts === 1).length} / 实际尝试：${report.attempts.filter((attempt) => attempt.variantAttempts > 0).length}`,
    `平均作答用时：${Math.round(report.averageSeconds)} 秒`,
    `疑似薄弱点：${weakLabels.join('、') || '无'}`,
    `建议学习路径：${pathLabels.join(' → ') || '无'}`,
    '',
  ];

  report.attempts.forEach((attempt, index) => {
    const question = findAnyQuestion(attempt.questionId);
    lines.push(`${index + 1}. ${question?.stem ?? attempt.questionId}`);
    if (attempt.kind !== 'answered') {
      lines.push(`状态：${attempt.kind === 'skipped' ? '已跳过' : '我不会'}；用时：${attempt.elapsedSeconds} 秒；未生成诊断。`, '');
      return;
    }
    const status = attemptStatusText(attempt);
    const saved = savedAnswer(attempt);
    lines.push(`状态：${status}；用时：${attempt.elapsedSeconds} 秒`);
    lines.push(`${saved.label}：最终答案：${saved.finalAnswer}；步骤：${saved.steps || '未填写'}`);
    if (attempt.submissions && attempt.submissions.length > 1) {
      lines.push(`之后又提交了 ${attempt.submissions.length - 1} 次修改。`);
    }
    lines.push(`最终答案：${attempt.finalAnswer}`);
    lines.push(`解题步骤：${attempt.steps.filter((step) => step.trim()).join(' → ') || '未填写'}`);
    const replies = attemptReplies(attempt);
    if (replies.length > 0) {
      replies.forEach((reply) => {
        lines.push(`第 ${reply.index} 次补答（${probeVerdictLabel[reply.verdict]}${reply.hintUsed ? '，作答前查看过提示' : ''}）：所答问题「${reply.question}」；学生原话「${reply.text}」；${reply.detail}`);
      });
    }
    if (attempt.probeHintUsed) lines.push('提示：本次作答查看过提示。');
    if (attempt.diagnosis) {
      lines.push(`诊断：${attempt.diagnosis.reason}`);
      lines.push(`证据：${attempt.diagnosis.evidence}`);
    }
    lines.push(`变式验证：${variantChoiceText(attempt)}`, '');
  });
  return lines.join('\n');
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续使用选区复制作为降级方案。
  }

  let textarea: HTMLTextAreaElement | null = null;
  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea?.remove();
  }
}

export default function SessionSummary({
  report,
  groupTitle,
  onRedoWrong,
  allowRedo = true,
  showCsvExport = true,
}: {
  report: SessionReport;
  groupTitle: string;
  onRedoWrong: () => void;
  /** 试用模式不开放错题重练，避免同一题被重复编号。 */
  allowRedo?: boolean;
  /** 试用模式使用专属 CSV 导出，不显示普通会话报告导出。 */
  showCsvExport?: boolean;
}) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const unanswered = report.attempts.filter((attempt) => attempt.kind === 'unanswered').length;
  const wrongCount = report.attempts.filter((attempt) => (
    ['diagnosed', 'process-error', 'unknown'].includes(attempt.diagnosis?.status ?? '')
  )).length;
  const variantAttempts = report.attempts.filter((attempt) => attempt.variantAttempts > 0);
  const variantFirstTry = variantAttempts.filter((attempt) => (
    attempt.verification === 'corrected' && attempt.variantAttempts === 1
  )).length;

  const copyReport = async () => {
    const success = await copyText(buildPlainTextReport(report, groupTitle));
    setCopied(success ? 'done' : 'failed');
  };

  return (
    <section className="practice-summary" data-testid="practice-summary" aria-labelledby="practice-summary-title">
      <div className="practice-summary__header">
        <div>
          <span>SESSION COMPLETE / {groupTitle}</span>
          <h3 id="practice-summary-title">这组题，已经有下一步。</h3>
          <p>报告只根据本次实际作答生成；每题明细区分整题通过与过程状态。</p>
        </div>
        <div className="practice-summary__actions">
          <button type="button" data-testid="practice-copy-report" className="outline-button" onClick={copyReport}>
            {copied === 'done' ? <Check aria-hidden="true" /> : <Clipboard aria-hidden="true" />}
            {copied === 'done' ? '已复制' : '复制纯文本报告'}
          </button>
          {allowRedo && wrongCount > 0 && (
            <button type="button" data-testid="practice-redo-wrong" className="solid-button" onClick={onRedoWrong}>
              <RotateCcw aria-hidden="true" />只重做错题（{wrongCount}）
            </button>
          )}
        </div>
      </div>
      <span className="practice-copy-status" role="status">
        {copied === 'failed' ? '复制失败，请检查浏览器剪贴板权限。' : copied === 'done' ? '纯文本报告已复制到剪贴板。' : ''}
      </span>

      <div className="practice-summary__metrics">
        <div><span>整题通过率</span><strong>{Math.round(report.accuracy)}%</strong></div>
        <div><span>整题通过 / 已作答</span><strong>{report.correct} / {report.answered}</strong></div>
        <div><span>平均用时</span><strong>{Math.round(report.averageSeconds)}s</strong></div>
        <div><span>薄弱知识点</span><strong>{report.weakNodeIds.length}</strong></div>
      </div>
      <p className="practice-summary__metric-note">
        整题通过率 = 整题通过数 ÷ 已作答数；跳过和“我不会”不计入分母。
      </p>
      <div className="practice-summary__statuses">
        <span>典型错误 {report.diagnosed}</span>
        <span>过程需检查 {report.processError}</span>
        <span>证据不足 {report.unknown}</span>
        <span>跳过 {report.skipped}</span>
        <span>我不会 {unanswered}</span>
        <span>变式首次答对 {variantFirstTry} / 尝试 {variantAttempts.length}</span>
      </div>

      {showCsvExport && (
        <CsvExportBar
          buildRows={(studentId) => rowsFromSessionReport(report, groupTitle, studentId)}
          filenamePrefix={`会话报告-${groupTitle}`}
          note="CSV 只包含本次会话的真实作答，可粘贴到教师视图聚合。"
          testId="practice-export-csv"
        />
      )}

      <div className="practice-summary__attempts" data-lenis-prevent>
        {report.attempts.map((attempt, index) => {
          const question = findAnyQuestion(attempt.questionId);
          const replies = attemptReplies(attempt);
          const saved = savedAnswer(attempt);
          return (
            <article key={`${attempt.questionId}-${index}`}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <div>
                <h4><MixedMath text={question ? stemLatex[question.id] ?? question.stem : attempt.questionId} /></h4>
                <p>{attempt.kind === 'answered' ? `答：${attempt.finalAnswer}` : attempt.kind === 'skipped' ? '已跳过' : '我不会'}</p>
                {attempt.kind === 'answered' && (
                  <details className="practice-evidence" data-testid={`practice-evidence-${index}`}>
                    <summary>查看诊断依据</summary>
                    <div className="practice-evidence__body">
                      <section>
                        <h5>{saved.label}</h5>
                        <p>最终答案：{saved.finalAnswer}</p>
                        <p>步骤：{saved.steps || '未填写'}</p>
                        {attempt.submissions && attempt.submissions.length > 1 && (
                          <small>之后又提交了 {attempt.submissions.length - 1} 次修改。</small>
                        )}
                      </section>
                      <section>
                        <h5>实际补答</h5>
                        {replies.length === 0 ? (
                          <p>本题没有补答。</p>
                        ) : (
                          <ol>
                            {replies.map((reply) => (
                              <li key={`${reply.index}-${reply.text}`}>
                                <span>第 {reply.index} 次补答 · {probeVerdictLabel[reply.verdict]}{reply.hintUsed ? ' · 作答前查看过提示' : ''}</span>
                                <small>所答问题：{reply.question}</small>
                                <blockquote>{reply.text}</blockquote>
                                <small>{reply.detail}</small>
                              </li>
                            ))}
                          </ol>
                        )}
                        {attempt.probeHintUsed && <small>本次作答查看过提示。</small>}
                      </section>
                      <section>
                        <h5>当前结论</h5>
                        <p>{attempt.diagnosis?.reason ?? '未生成诊断'}</p>
                        {attempt.diagnosis?.evidence && <small>{attempt.diagnosis.evidence}</small>}
                      </section>
                      <section>
                        <h5>变式结果</h5>
                        <p>{variantChoiceText(attempt)}</p>
                      </section>
                    </div>
                  </details>
                )}
              </div>
              <div>
                <b>{attemptStatusText(attempt)}</b>
                <small>{attempt.elapsedSeconds}s · {verificationText(attempt)}</small>
              </div>
            </article>
          );
        })}
      </div>

      <div className="practice-summary__insights">
        <LearningPath
          weakNodeIds={report.weakNodeIds}
          learningPathIds={report.learningPathIds}
          title="本组建议补习顺序"
          emptyText={report.answered === 0 ? '本组没有实际作答，因此不生成薄弱点和补习顺序。' : '本组没有已确认的薄弱点，无需生成补习顺序。'}
          expanded
        />
        <Suspense fallback={<p className="practice-graph-loading">正在加载知识图谱…</p>}>
          <KnowledgeGraph result={report} full />
        </Suspense>
      </div>
    </section>
  );
}

import { Download, FlaskConical, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { TRIAL_STUDENT_IDS, type TrialStudentId } from '../../data/trial';
import type { TrialRecordsSummary } from '../../services/trialRecords';

export default function TrialBar({
  studentId,
  summary,
  sessionActive,
  foreignSession,
  onStudentChange,
  onStart,
  onExport,
  onClear,
}: {
  studentId: TrialStudentId | '';
  summary: TrialRecordsSummary;
  sessionActive: boolean;
  foreignSession: boolean;
  onStudentChange: (value: TrialStudentId | '') => void;
  onStart: () => void;
  onExport: () => void;
  onClear: () => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [exported, setExported] = useState(false);

  const exportCsv = () => {
    onExport();
    setExported(true);
  };

  return (
    <section className="practice-trial" data-testid="practice-trial" aria-labelledby="practice-trial-title">
      <div className="practice-trial__head">
        <div>
          <span><FlaskConical aria-hidden="true" />TRIAL MODE / 4 QUESTIONS</span>
          <h2 id="practice-trial-title">真人试用：只记编号，不记姓名。</h2>
          <p>
            学生从 S01–S05 中手动选择，每份作答自动编号 A01 起。记录首次提交、修改后提交和变式的第一次选择；
            导出时「老师首错行」留空，由数学老师独立填写。
          </p>
        </div>
        <span className="practice-trial__flag">?trial=1</span>
      </div>

      <div className="practice-trial__controls">
        <label className="practice-trial__student">
          <span>学生编号</span>
          <select
            value={studentId}
            onChange={(event) => onStudentChange(event.target.value as TrialStudentId | '')}
            disabled={sessionActive && Boolean(studentId)}
            data-testid="trial-student"
          >
            <option value="">请选择</option>
            {TRIAL_STUDENT_IDS.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="solid-button"
          onClick={onStart}
          disabled={!studentId}
          data-testid="trial-start"
        >
          <FlaskConical aria-hidden="true" />
          {sessionActive ? '继续当前试用' : '开始试用的 4 道题'}
        </button>
        <button
          type="button"
          className="outline-button"
          onClick={exportCsv}
          disabled={summary.answers === 0}
          data-testid="trial-export"
        >
          <Download aria-hidden="true" />导出试用 CSV
        </button>
        <button
          type="button"
          className="practice-text-button"
          onClick={() => {
            if (!confirmClear) {
              setConfirmClear(true);
              return;
            }
            onClear();
            setConfirmClear(false);
            setExported(false);
          }}
          disabled={summary.answers === 0}
          data-testid="trial-clear"
        >
          <Trash2 aria-hidden="true" />{confirmClear ? '再次点击确认清空' : '清空试用记录'}
        </button>
      </div>

      <p className="practice-trial__progress">
        已记录 <strong>{summary.answers}</strong> 份作答
        <span>修改后提交 {summary.modifiedAnswers} 份</span>
        <span>变式首次选择 {summary.variants} 份</span>
        {TRIAL_STUDENT_IDS.map((id) => (
          <span key={id}>{id}：{summary.byStudent[id]}</span>
        ))}
      </p>
      {sessionActive && studentId && <p className="practice-trial__note">试用进行中，学生编号已锁定；完成或结束后再切换学生。</p>}
      {foreignSession && (
        <p className="practice-trial__warning">
          当前有普通练习会话未完成。开始试用会替换当前会话；如需保留，请先复制报告或导出。
        </p>
      )}
      {exported && <p className="practice-trial__note">CSV 已交给浏览器下载；「老师首错行」等老师列仍为空。</p>}
      <p className="practice-trial__note">
        记录只存在当前浏览器，不上传服务器。没有收集姓名、学校或联系方式。
      </p>
    </section>
  );
}

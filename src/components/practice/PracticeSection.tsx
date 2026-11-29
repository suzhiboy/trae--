import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Braces, Clock3 } from 'lucide-react';
import { initPractice, type PracticeAnimationController } from '../../animations/initPractice';
import { getPracticeGroup, type PracticeGroup } from '../../data/practiceGroups';
import { getQuestionRule, questionRules } from '../../data/practiceRules';
import { findAnyQuestion, trialGroup, type TrialStudentId } from '../../data/trial';
import { usePracticeSession } from '../../hooks/usePracticeSession';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { downloadCsvFile } from '../../services/downloadCsv';
import {
  clearTrialRecords,
  loadTrialRecords,
  loadTrialStudent,
  recordTrialSubmission,
  recordTrialVariantFirstChoice,
  saveTrialRecords,
  saveTrialStudent,
  summarizeTrialRecords,
  toTrialCsv,
  type TrialAnswerRecord,
} from '../../services/trialRecords';
import HistoryPanel from '../HistoryPanel';
import LearningPath from '../LearningPath';
import { RollingNumber } from '../RollingDigits';
import DiagnosisPanel from './DiagnosisPanel';
import GroupPicker from './GroupPicker';
import QuestionCard from './QuestionCard';
import SessionSummary from './SessionSummary';
import TrialBar from './TrialBar';

// 知识图谱依赖 @xyflow/react，只在产生诊断结果后加载。
const KnowledgeGraph = lazy(() => import('../KnowledgeGraph'));

export default function PracticeSection() {
  const root = useRef<HTMLElement>(null);
  const animations = useRef<PracticeAnimationController | null>(null);
  const reducedMotion = useReducedMotion();
  const { state, dispatch, history, startGroup, redoWrong, clearHistory } = usePracticeSession();
  const trialMode = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('trial') === '1',
    [],
  );
  const [trialStudent, setTrialStudent] = useState<TrialStudentId | ''>(() => loadTrialStudent());
  const [trialRecords, setTrialRecords] = useState<TrialAnswerRecord[]>(() => loadTrialRecords());
  const trialSummary = useMemo(() => summarizeTrialRecords(trialRecords), [trialRecords]);
  const currentDraft = state.drafts[state.currentIndex] ?? null;
  const currentDiagnosis = currentDraft?.diagnosis ?? null;
  const currentQuestion = currentDraft
    ? findAnyQuestion(currentDraft.questionId)
    : null;
  const groupTitle = getPracticeGroup(state.groupId)?.title ?? '错题重练';
  const patternCount = Object.values(questionRules).reduce((total, rule) => total + rule.errorPatterns.length, 0);
  const trialSessionActive = trialMode
    && state.groupId === trialGroup.id
    && state.phase !== 'idle'
    && state.phase !== 'summary';
  const foreignSession = trialMode
    && state.phase !== 'idle'
    && state.phase !== 'summary'
    && state.groupId !== trialGroup.id;

  useEffect(() => { saveTrialStudent(trialStudent); }, [trialStudent]);
  useEffect(() => { saveTrialRecords(trialRecords); }, [trialRecords]);

  // 首次提交分配 A01；同一题改完再提交追加为修改轮次。只记录试用题组。
  useEffect(() => {
    if (!trialMode || !trialStudent || state.groupId !== trialGroup.id || !state.sessionId) return;
    if (state.phase !== 'diagnosed' && state.phase !== 'verifying') return;
    const draft = currentDraft;
    if (!draft) return;
    const diagnosis = draft.diagnosis;
    if (!diagnosis) return;
    setTrialRecords((current) => recordTrialSubmission(current, {
      studentId: trialStudent,
      sessionId: state.sessionId!,
      questionId: draft.questionId,
      finalAnswer: draft.finalAnswer,
      steps: draft.steps,
      diagnosis,
    }).records);
  }, [
    currentDiagnosis,
    currentDraft?.finalAnswer,
    currentDraft?.questionId,
    currentDraft?.steps,
    state.groupId,
    state.phase,
    state.sessionId,
    trialMode,
    trialStudent,
  ]);

  // 只记录变式第一次选择；重试选择不覆盖首次记录。
  useEffect(() => {
    if (!trialMode || !trialStudent || state.groupId !== trialGroup.id || !state.sessionId) return;
    if (!currentDraft?.diagnosis || !currentDraft.selectedVariantOptionId || currentDraft.variantAttempts < 1) return;
    const pattern = getQuestionRule(currentDraft.questionId)?.errorPatterns.find(
      (item) => item.id === currentDraft.diagnosis?.matchedPatternId,
    );
    const option = pattern?.variant.options.find(
      (item) => item.id === currentDraft.selectedVariantOptionId,
    );
    if (!option) return;
    setTrialRecords((current) => recordTrialVariantFirstChoice(current, {
      sessionId: state.sessionId!,
      questionId: currentDraft.questionId,
      optionId: option.id,
      optionText: option.text,
      correct: pattern?.variant.correctOptionId === option.id,
    }));
  }, [
    currentDiagnosis,
    currentDraft?.questionId,
    currentDraft?.selectedVariantOptionId,
    currentDraft?.variantAttempts,
    state.groupId,
    state.sessionId,
    trialMode,
    trialStudent,
  ]);

  useEffect(() => {
    if (!root.current) return;
    const controller = initPractice(root.current, reducedMotion);
    animations.current = controller;
    return () => {
      controller.destroy();
      animations.current = null;
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (state.phase !== 'idle' && state.phase !== 'summary') animations.current?.enterQuestion();
  }, [state.currentIndex, state.sessionId]);

  useEffect(() => {
    if (currentDraft?.diagnosis) animations.current?.enterDiagnosis();
  }, [currentDraft?.diagnosis]);

  const selectGroup = (group: PracticeGroup) => {
    animations.current?.exitQuestion();
    startGroup(group);
  };

  const startTrial = () => {
    if (!trialStudent) return;
    if (trialSessionActive) {
      document.querySelector('[data-practice-question]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    animations.current?.exitQuestion();
    startGroup(trialGroup);
  };

  const exportTrial = () => {
    downloadCsvFile('试用记录-全部.csv', toTrialCsv(trialRecords));
  };

  const clearTrial = () => {
    clearTrialRecords();
    setTrialRecords([]);
  };

  return (
    <section className="practice section-shell" id="practice" data-testid="practice" ref={root} aria-labelledby="practice-title">
      <div className="section-heading">
        <div>
          <span className="section-index">
            {trialMode ? 'TRIAL / 4 QUESTIONS' : `PRACTICE / 12 QUESTIONS · ${patternCount} PATTERNS`}
          </span>
          <h2 id="practice-title" data-reveal>把错误，变成下一步。</h2>
        </div>
        <span className="section-count">{trialMode ? '0004' : '0012'}</span>
      </div>

      {trialMode && (
        <TrialBar
          studentId={trialStudent}
          summary={trialSummary}
          sessionActive={trialSessionActive}
          foreignSession={foreignSession}
          onStudentChange={setTrialStudent}
          onStart={startTrial}
          onExport={exportTrial}
          onClear={clearTrial}
        />
      )}

      <div className="practice-intro">
        <p>
          {trialMode
            ? '按平时习惯完成 F1、S1、F2、S2 四题。系统只记录匿名编号、最终答案、原始步骤和变式的第一次选择；不会记录姓名、学校或联系方式。'
            : '选一个题组，写下最终答案和推导过程。同一个错答的不同原因，会在步骤证据里分开；结论可以修改、复查，再用变式验证。'}
        </p>
        <span><Braces aria-hidden="true" />{trialMode ? 'ANONYMOUS IDS / NO PERSONAL DATA' : 'LOCAL RULES / NO GUESSWORK'}</span>
      </div>

      {!trialMode && <GroupPicker activeGroupId={state.groupId} onSelect={selectGroup} />}

      {state.phase === 'idle' && !trialMode && (
        <div className="practice-idle">
          <span>READY / 0001</span>
          <h3>从一道题开始，<br />找到真正需要复习的地方。</h3>
          <p>最终答案独立提交；步骤可以逐行展开。证据不足时只提示补充过程，不把陌生错答编造成确定错因。</p>
          <a href="#practice" onClick={(event) => {
            event.preventDefault();
            root.current?.querySelector<HTMLButtonElement>('[data-testid="group-function"]')?.focus();
          }}>选择题组后开始<ArrowDown aria-hidden="true" /></a>
        </div>
      )}

      {state.phase !== 'idle' && state.phase !== 'summary' && currentDraft && currentQuestion && (
        <div className="practice-session">
          <div className="practice-progress">
            <div>
              <span>{groupTitle} / SESSION</span>
              <strong><RollingNumber value={state.currentIndex + 1} /><i>/</i><RollingNumber value={state.questionIds.length} /></strong>
            </div>
            <div className="practice-timer" aria-label={`本题已用时 ${currentDraft.elapsedSeconds} 秒`}>
              <Clock3 aria-hidden="true" />
              <RollingNumber value={currentDraft.elapsedSeconds} />
              <span>SEC</span>
            </div>
          </div>

          <div className="practice-workspace">
            <div className="practice-question-stage">
              <QuestionCard
                key={`${state.sessionId}-${currentQuestion.id}`}
                question={currentQuestion}
                draft={currentDraft}
                phase={state.phase}
                dispatch={dispatch}
                isLast={state.currentIndex === state.questionIds.length - 1}
                onLeaveQuestion={() => animations.current?.exitQuestion()}
              />
            </div>
            <DiagnosisPanel
              question={currentQuestion}
              draft={currentDraft}
              verifying={state.phase === 'verifying'}
              dispatch={dispatch}
            />
          </div>

          {currentDraft.diagnosis && (
            <div className="practice-insights">
              <LearningPath
                weakNodeIds={currentDraft.diagnosis.weakNodeIds}
                learningPathIds={currentDraft.diagnosis.learningPathIds}
                steps={currentDraft.diagnosis.steps}
                confidence={currentDraft.diagnosis.confidence}
                emptyText={currentDraft.diagnosis.status === 'correct'
                  ? '答案正确，本次无需生成补习顺序。'
                  : '补充更多解题证据后，再确定需要复习的路径。'}
              />
              <Suspense fallback={<p className="practice-graph-loading">正在加载知识图谱…</p>}>
                <KnowledgeGraph result={currentDraft.diagnosis} />
              </Suspense>
            </div>
          )}
        </div>
      )}

      {state.phase === 'summary' && state.report && (
        <SessionSummary
          report={state.report}
          groupTitle={groupTitle}
          onRedoWrong={redoWrong}
          allowRedo={!trialMode}
          showCsvExport={!trialMode}
        />
      )}

      <HistoryPanel history={history} onClear={clearHistory} />
      <div className="practice-sr-only" role="status" aria-live="polite" aria-atomic="true">{state.announcement}</div>
    </section>
  );
}

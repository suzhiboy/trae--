import { useState } from 'react';
import { HelpCircle, Send, ShieldQuestion, XCircle } from 'lucide-react';
import type { ProbeReply, ProbeStage } from '../../types';

const verdictLabel: Record<ProbeReply['verdict'], string> = {
  correct: '本次算对',
  error: '本次有证据出错',
  unclear: '无法复算，已保留原话',
  declined: '暂时不会',
};

/**
 * 可回答的追问：只展示当前待答的问题，不预填算式或答案。
 * 首页演示与正式练习共用这一组件，核验结论全部来自同一套引擎。
 */
export default function ProbeCard({
  stage,
  replies,
  hintUsed,
  onAnswer,
  onEnd,
  onShowHint,
  idPrefix,
}: {
  stage: ProbeStage | null;
  replies: ProbeReply[];
  hintUsed: boolean;
  onAnswer: (text: string) => void;
  onEnd: () => void;
  onShowHint: () => void;
  idPrefix: string;
}) {
  const [text, setText] = useState('');
  const [hintOpen, setHintOpen] = useState(false);

  if (replies.length === 0 && !stage) return null;

  const submit = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onAnswer(trimmed);
    setText('');
  };

  return (
    <div className="practice-probe" data-testid={`${idPrefix}-probe`}>
      {replies.length > 0 && (
        <ol className="practice-probe__replies" aria-label="已提交的补答">
          {replies.map((reply) => (
            <li key={`${reply.index}-${reply.text}`} data-testid={`${idPrefix}-probe-reply-${reply.index}`}>
              <span>第 {reply.index} 次补答 · {verdictLabel[reply.verdict]}</span>
              <blockquote>{reply.text}</blockquote>
              <small>{reply.detail}</small>
              {reply.hintUsed && <small>作答前查看过提示</small>}
            </li>
          ))}
        </ol>
      )}

      {stage && (
        <div className="practice-probe__pending">
          <p className="practice-probe__question">
            <ShieldQuestion aria-hidden="true" />
            {stage.question}
          </p>
          <div className="practice-probe__form">
            <input
              data-testid={`${idPrefix}-probe-input`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                event.stopPropagation();
                submit(text);
              }}
              placeholder="写下这一步的算式或结果"
              autoComplete="off"
              spellCheck={false}
              aria-label="回答这个追问"
            />
            <button
              type="button"
              data-testid={`${idPrefix}-probe-submit`}
              className="outline-button"
              onClick={() => submit(text)}
              disabled={!text.trim()}
            >
              <Send aria-hidden="true" />提交补答
            </button>
          </div>
          <div className="practice-probe__actions">
            <button
              type="button"
              data-testid={`${idPrefix}-probe-decline`}
              className="practice-text-button"
              onClick={() => submit('暂时不会')}
            >
              暂时不会
            </button>
            <button
              type="button"
              data-testid={`${idPrefix}-probe-hint`}
              className="practice-text-button"
              onClick={() => {
                setHintOpen(true);
                onShowHint();
              }}
            >
              <HelpCircle aria-hidden="true" />{hintUsed || hintOpen ? '已显示提示' : '查看提示'}
            </button>
            <button
              type="button"
              data-testid={`${idPrefix}-probe-end`}
              className="practice-text-button"
              onClick={onEnd}
            >
              <XCircle aria-hidden="true" />结束追问
            </button>
          </div>
          {(hintOpen || hintUsed) && (
            <p className="practice-probe__hint" data-testid={`${idPrefix}-probe-hint-text`}>
              提示：{stage.hint}
            </p>
          )}
          <small className="practice-probe__note">
            先自己尝试；完整订正与这一步的解析在提交补答之后才显示。也可以结束追问，结论只依据已有证据。
          </small>
        </div>
      )}
    </div>
  );
}

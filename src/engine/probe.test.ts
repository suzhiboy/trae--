import { describe, expect, it } from 'vitest';
import { diagnoseAttempt } from './attempt';
import { pendingProbeStage, verifyProbeReply, getProbeModel } from './probe';
import type { ProbeReplyInput } from '../types';

const questionId = 'function-negative-input';

function reply(
  stageId: string,
  text: string,
  index = 1,
  attemptVersion = 1,
): ProbeReplyInput {
  const stage = getProbeModel(questionId)!.stages.find((item) => item.id === stageId)!;
  return {
    questionId,
    index,
    attemptVersion,
    stageId,
    question: stage.question,
    text,
    hintUsed: false,
  };
}

/** 三个分支的共同起点：只写最终答案 2，草稿为空。 */
function answerOnly(replies: ProbeReplyInput[] = [], ended = false) {
  return diagnoseAttempt({
    questionId,
    finalAnswer: '2',
    steps: [],
    probeReplies: replies,
    probeEnded: ended,
  });
}

describe('追问补答：三个分支', () => {
  it('起点只列候选原因，并给出第一个可回答的追问', () => {
    const diagnosis = answerOnly();

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.weakNodeIds).toEqual([]);
    expect(diagnosis.probeQuestion).toBe('把 x=-1 代入后，-2x 这一项是多少？可以写出你的算式。');
    expect(diagnosis.probeStageId).toBe('linear-term');
    expect(pendingProbeStage(questionId, [])?.id).toBe('linear-term');
  });

  it('补答 A：一次项算成 -2，引用第 1 次补答并指出应为 +2，不虚构原稿错行', () => {
    const diagnosis = answerOnly([reply('linear-term', '-2×(-1)=-2')]);

    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('negative-linear-term-sign');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.focusStepIndex).toBeNull();
    expect(diagnosis.stepQuote).toBeNull();
    expect(diagnosis.evidence).toContain('第 1 次补答「-2×(-1)=-2」');
    expect(diagnosis.evidence).toContain('+2');
    expect(diagnosis.probeQuote).toEqual({ index: 1, text: '-2×(-1)=-2' });
    expect(diagnosis.weakNodeIds).toEqual(['function-value']);
    expect(diagnosis.probeQuestion).toBeNull();
  });

  it('补答 B：一次项算对只确认这一项，并继续追问相加的数', () => {
    const diagnosis = answerOnly([reply('linear-term', '-2×(-1)=+2')]);

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.weakNodeIds).toEqual([]);
    expect(diagnosis.evidence).toContain('第 1 次补答「-2×(-1)=+2」');
    expect(diagnosis.evidence).toContain('算对');
    expect(diagnosis.probeQuestion).toBe('你当时把哪几个数相加，得到多少？');
    expect(diagnosis.probeStageId).toBe('final-sum');
  });

  it('补答 B 续：写出 1+2+3=2 后引用第 2 次补答并定位加法错误', () => {
    const diagnosis = answerOnly([
      reply('linear-term', '-2×(-1)=+2', 1),
      reply('final-sum', '1+2+3=2', 2),
    ]);

    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('final-addition-error');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.evidence).toContain('第 2 次补答「1+2+3=2」');
    expect(diagnosis.evidence).toContain('6');
    expect(diagnosis.probeQuote).toEqual({ index: 2, text: '1+2+3=2' });
  });

  it('补答 B 改写为 1+2+3=6：本次求和正确，只提示核对最终答案，不反推加法错因', () => {
    const diagnosis = answerOnly([
      reply('linear-term', '-2×(-1)=+2', 1),
      reply('final-sum', '1+2+3=6', 2),
    ]);

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.weakNodeIds).toEqual([]);
    expect(diagnosis.reason).toContain('不一致');
    expect(diagnosis.evidence).toContain('第 2 次补答「1+2+3=6」');
    expect(diagnosis.evidence).toContain('不能据此反推');
    expect(diagnosis.probe).toContain('核对最终答案');
    expect(diagnosis.probeQuestion).toBeNull();
  });

  it('补答 C：写“不确定”保持证据不足，可继续补写，也可结束', () => {
    const open = answerOnly([reply('linear-term', '我不确定')]);

    expect(open.status).toBe('unknown');
    expect(open.matchedPatternId).toBeNull();
    expect(open.weakNodeIds).toEqual([]);
    expect(open.probeQuestion).toBe('把 x=-1 代入后，-2x 这一项是多少？可以写出你的算式。');
    expect(open.probeReplies?.[0]).toMatchObject({ verdict: 'declined', text: '我不确定' });

    const ended = answerOnly([reply('linear-term', '我不确定')], true);
    expect(ended.status).toBe('unknown');
    expect(ended.matchedPatternId).toBeNull();
    expect(ended.weakNodeIds).toEqual([]);
    expect(ended.probeQuestion).toBeNull();
    expect(ended.probe).toBeNull();
  });
});

describe('追问补答：边界', () => {
  it('看不懂的补答保留原话并说明还缺什么，不确认薄弱点', () => {
    const diagnosis = answerOnly([reply('linear-term', '我觉得是负的那个数')]);

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.weakNodeIds).toEqual([]);
    expect(diagnosis.probeReplies?.[0]).toMatchObject({ verdict: 'unclear' });
    expect(diagnosis.probeReplies?.[0].detail).toContain('我觉得是负的那个数');
    expect(diagnosis.probeQuestion).toContain('-2x');
  });

  it('只回答结果也能核验，短答 -2 视为一次项符号写反', () => {
    const diagnosis = answerOnly([reply('linear-term', '-2')]);
    expect(diagnosis.matchedPatternId).toBe('negative-linear-term-sign');
  });

  it('求和阶段只写结果时说明还缺相加的数，不判加法错', () => {
    const diagnosis = answerOnly([
      reply('linear-term', '+2', 1),
      reply('final-sum', '2', 2),
    ]);

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.probeReplies?.[1]).toMatchObject({ verdict: 'unclear' });
  });

  it('与本题无关的算式不会被当成这一项的错', () => {
    const diagnosis = answerOnly([reply('linear-term', '1+2+3=6')]);

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.probeReplies?.[0].verdict).toBe('unclear');
  });

  it('改稿后重新提交按新输入诊断，旧补答不参与当前结论', () => {
    const diagnosis = diagnoseAttempt({
      questionId,
      finalAnswer: '6',
      steps: ['f(-1)=1+2+3=6'],
    });

    expect(diagnosis.status).toBe('correct');
    expect(diagnosis.firstWrongStepIndex).toBeNull();
    expect(diagnosis.matchedPatternId).toBeNull();
  });

  it('草稿已能定位错因时不追问，补答也不覆盖草稿证据', () => {
    const diagnosis = diagnoseAttempt({
      questionId,
      finalAnswer: '2',
      steps: ['f(-1)=1-2+3=2'],
      probeReplies: [reply('linear-term', '-2×(-1)=-2')],
    });

    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('negative-linear-term-sign');
    expect(diagnosis.firstWrongStepIndex).toBe(0);
    expect(diagnosis.stepQuote).toBe('f(-1)=1-2+3=2');
    expect(diagnosis.probeQuestion).toBeUndefined();
  });

  it('试用迁移题使用同一套追问规则', () => {
    const stage = getProbeModel('trial-function-transfer');
    expect(stage?.stages.map((item) => item.id)).toEqual(['linear-term', 'final-sum']);

    const diagnosis = diagnoseAttempt({
      questionId: 'trial-function-transfer',
      finalAnswer: '-3',
      steps: [],
      probeReplies: [{
        questionId: 'trial-function-transfer',
        index: 1,
        attemptVersion: 1,
        stageId: 'linear-term',
        question: stage!.stages[0].question,
        text: '-4×(-2)=-8',
        hintUsed: false,
      }],
    });

    expect(diagnosis.status).toBe('diagnosed');
    expect(diagnosis.matchedPatternId).toBe('transfer-linear-sign');
  });

  it('核验函数只判断这一轮问的那一步', () => {
    const model = getProbeModel(questionId)!;
    expect(verifyProbeReply(model.stages[0], '-2×(-1)=+2').verdict).toBe('correct');
    expect(verifyProbeReply(model.stages[0], '-2×(-1)=-2')).toMatchObject({
      verdict: 'error',
      matchedPatternId: 'negative-linear-term-sign',
    });
    expect(verifyProbeReply(model.stages[1], '1+2+3=2')).toMatchObject({
      verdict: 'error',
      matchedPatternId: 'final-addition-error',
    });
    expect(verifyProbeReply(model.stages[1], '1+2+3=6').verdict).toBe('correct');
  });
});

describe('求和追问：逐段复算等式链并核对所问步骤', () => {
  const sumStage = getProbeModel(questionId)!.stages.find((stage) => stage.id === 'final-sum')!;

  it('1+2+4=6 的左边不是这一轮要加的同一组数，不能判对', () => {
    const result = verifyProbeReply(sumStage, '1+2+4=6');

    expect(result.verdict).toBe('unclear');
    expect(result.matchedPatternId).toBeNull();
    expect(result.detail).toContain('1+2+4=6');
    expect(result.detail).toContain('你写的相加的数与它们不同');
  });

  it('1+2+3=7=6 的等式链中间不成立，不能因为末尾是 6 就判对', () => {
    const result = verifyProbeReply(sumStage, '1+2+3=7=6');

    expect(result.verdict).toBe('unclear');
    expect(result.matchedPatternId).toBeNull();
    expect(result.detail).toContain('1+2+3=7=6');
    expect(result.detail).toContain('中间的数值并不相等');
  });

  it('3×2=2 不是所问的加法步骤，不能据此确认原题的加法错因', () => {
    const result = verifyProbeReply(sumStage, '3×2=2');

    expect(result.verdict).toBe('unclear');
    expect(result.matchedPatternId).toBeNull();
    expect(result.detail).toContain('3×2=2');
  });

  it('1+2+3=2 仍在所问步骤上定位加法错误', () => {
    const result = verifyProbeReply(sumStage, '1+2+3=2');

    expect(result).toMatchObject({
      verdict: 'error',
      matchedPatternId: 'final-addition-error',
    });
    expect(result.detail).toContain('1+2+3=2');
  });

  it('3+2+1=6 是等价写法，仍可通过并引用学生原话', () => {
    const result = verifyProbeReply(sumStage, '3+2+1=6');

    expect(result.verdict).toBe('correct');
    expect(result.detail).toContain('3+2+1=6');
    expect(result.detail).not.toContain('1+2+3=6');
  });

  it('首页演示与正式练习走同一入口，对同样的错误链给出同样的 unclear 结论', () => {
    const diagnosis = answerOnly([
      reply('linear-term', '-2×(-1)=+2', 1),
      reply('final-sum', '1+2+4=6', 2),
    ]);

    expect(diagnosis.status).toBe('unknown');
    expect(diagnosis.matchedPatternId).toBeNull();
    expect(diagnosis.probeReplies?.[1]).toMatchObject({ verdict: 'unclear' });
    expect(diagnosis.probeReplies?.[1].detail).toContain('1+2+4=6');
    expect(diagnosis.probeStageId).toBe('final-sum');
  });
});

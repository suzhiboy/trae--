import type { ErrorPattern, QuestionRule } from '../types';
import { normalizeAnswer } from '../engine/normalize';

function normalizePatterns(patterns: ErrorPattern[]): ErrorPattern[] {
  return patterns.map((pattern) => ({
    ...pattern,
    answers: [...new Set(pattern.answers.map(normalizeAnswer))],
    stepSignatures: [...new Set(pattern.stepSignatures.map(normalizeAnswer))],
  }));
}

const rawTrialRules: Record<string, QuestionRule> = {
  'trial-function-transfer': {
    targetNodeId: 'function-value',
    correctAnswers: ['13', 'g(-2)=13'],
    correctEvidence: 'g(-2)=(-2)²-4×(-2)+1=4+8+1=13，负数代入后一次项的值为 +8。',
    stepModel: {
      kind: 'function-substitution',
      left: 'g(-2)',
      expectedValue: 13,
      arithmeticPatternId: 'transfer-final-addition-error',
      arithmeticHint: '4+8+1=13；代入正确时，出错的是最后的加法或常数项。',
      terms: [
        {
          value: 4,
          label: '平方项',
          patternId: 'transfer-square-sign',
          hint: '(-2)²=4，不是 -4。',
        },
        {
          value: 8,
          label: '一次项',
          patternId: 'transfer-linear-sign',
          hint: '-4×(-2)=+8，不是 -8。',
        },
        {
          value: 1,
          label: '常数项',
          patternId: 'transfer-final-addition-error',
          hint: '常数项 +1 应保留，最后再合并。',
        },
      ],
    },
    probeModel: {
      kind: 'function-probe',
      stages: [
        {
          id: 'linear-term',
          kind: 'product',
          question: '把 x=-2 代入后，-4x 这一项是多少？可以写出你的算式。',
          expression: '-4×(-2)',
          expected: 8,
          wrongPatternId: 'transfer-linear-sign',
          nextStageId: 'final-sum',
          hint: '把 -4 与 -2 相乘：先算 4×2，再判断两个负号相乘的符号。',
        },
        {
          id: 'final-sum',
          kind: 'sum',
          question: '你当时把哪几个数相加，得到多少？',
          expression: '4+8+1',
          expected: 13,
          wrongPatternId: 'transfer-final-addition-error',
          nextStageId: null,
          hint: '把代入后的三项按顺序相加，并写成“左边=右边”的等式。',
        },
      ],
    },
    errorPatterns: [
      {
        id: 'transfer-linear-sign',
        answers: ['-3', 'g(-2)=-3'],
        stepSignatures: ['g(-2)=4-8+1', 'g(-2)=(-2)^2-8+1'],
        weakNodeId: 'function-value',
        reason: '负数代入函数时，一次项的符号处理有误',
        evidence: '如果代入 x=-2 后把 -4x 算成 -8，就会得到 4-8+1=-3，与本次错答吻合。该模式只是错因假设，仍需结合代入过程确认。',
        stepEvidence: '你的草稿把 -4×(-2) 写成了 -8；一次项应为 +8，代入式应是 4+8+1。',
        correction: 'g(-2)=(-2)²-4×(-2)+1=4+8+1=13，关键是 -4×(-2)=+8。',
        probe: '你代入后，-4x 这一项是多少？',
        steps: [
          '复习函数值求解，把 x=-2 用括号代入解析式的每一个 x。',
          '单独计算 -4×(-2)=+8，再按顺序合并 4+8+1。',
          '追问：若 h(x)=x²-3x+2，求 h(-2)，并写出 -3x 代入后的符号。',
        ],
        variant: {
          stem: '已知 h(x)=x²-3x+2，则 h(-2) 等于多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '0', explanation: '这是把 -3×(-2) 错算为 -6 后得到的 4-6+2。' },
            { id: 'b', text: '12', explanation: '正确，h(-2)=4+6+2=12。' },
            { id: 'c', text: '4', explanation: '这是把平方项错算为 -4 后得到的 -4+6+2。' },
          ],
        },
      },
      {
        id: 'transfer-square-sign',
        answers: ['5', 'g(-2)=5'],
        stepSignatures: ['g(-2)=-4+8+1', 'g(-2)=-(-2)^2+8+1'],
        weakNodeId: 'function-value',
        reason: '求函数值时把负数的平方误算为负数',
        evidence: '把 (-2)² 误算成 -4、同时把 -4×(-2) 算成 +8，会得到 -4+8+1=5；实际上 (-2)²=4。',
        stepEvidence: '你的草稿把 (-2)² 写成了 -4；平方项应为 4，代入式应是 4+8+1。',
        correction: '先算 (-2)²=4，再算 -4×(-2)=8，所以 g(-2)=4+8+1=13。',
        probe: '你代入后，(-2)² 这一项是多少？',
        steps: [
          '区分 (-a)² 与 -a²：前者的底数是 -a，平方结果非负。',
          '把平方项与一次项分别计算为 4 和 8，最后加上常数项 1。',
          '追问：若 k(x)=2x²-3x+1，求 k(-2)，并分别写出两项的值。',
        ],
        variant: {
          stem: '已知 k(x)=2x²-3x+1，则 k(-2) 等于多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '-1', explanation: '这是把 2×(-2)² 错算为 -8 后得到的 -8+6+1。' },
            { id: 'b', text: '15', explanation: '正确，k(-2)=8+6+1=15。' },
            { id: 'c', text: '3', explanation: '这是把 -3×(-2) 错算为 -6 后得到的 8-6+1。' },
          ],
        },
      },
      {
        id: 'transfer-final-addition-error',
        answers: ['9', '12', 'g(-2)=9', 'g(-2)=12'],
        stepSignatures: ['g(-2)=4+8+1=9', 'g(-2)=4+8+1=12'],
        weakNodeId: 'function-value',
        reason: '代入正确，但最后的加法计算有误',
        evidence: '如果已经写出 4+8+1，却把和算成 9 或 12，说明符号处理可能正确，出错的是最后的加法。该模式只是错因假设，仍需结合计算过程确认。',
        stepEvidence: '你的代入式 4+8+1 是正确的，但 4+8+1=13；出错的是最后的加法。',
        correction: 'g(-2)=4+8+1=13：先算 4+8=12，再加 1 得到 13。',
        probe: '代入后 4+8+1，你最后算出的和是多少？',
        steps: [
          '先确认代入式：g(-2)=(-2)²-4×(-2)+1=4+8+1。',
          '按从左到右计算 4+8=12，再加 1 得到 13。',
          '追问：若 m(x)=x²-x+4，求 m(-2)，先写代入式再算最后的加法。',
        ],
        variant: {
          stem: '已知 m(x)=x²-x+4，则 m(-2) 等于多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '8', explanation: '这是最后合并时漏加了一次项 2 后得到的结果。' },
            { id: 'b', text: '10', explanation: '正确，m(-2)=4+2+4=10。' },
            { id: 'c', text: '6', explanation: '这是把一次项的 +2 又写成了 -2 后得到的 4-2+4。' },
          ],
        },
      },
    ],
  },
  'trial-set-union-complement': {
    targetNodeId: 'set-operations',
    correctAnswers: ['{4,5}', '4,5', 'U\\(A∪B)={4,5}', 'U\\{1,2,3}={4,5}'],
    correctEvidence: 'A∪B={1,2,3}，所以它在 U 中的补集为 U\\{1,2,3}={4,5}。',
    stepModel: {
      kind: 'set-union-complement',
      labels: { universe: 'U', a: 'A', b: 'B' },
      universe: ['1', '2', '3', '4', '5'],
      a: ['1', '2'],
      b: ['2', '3'],
      unionAsIntersectionPatternId: 'trial-union-as-intersection',
      complementOfIntersectionPatternId: 'trial-complement-of-intersection',
      complementMismatchPatternId: 'trial-complement-missing-elements',
    },
    errorPatterns: [
      {
        id: 'trial-union-complement-omitted',
        answers: ['{1,2,3}', 'A∪B={1,2,3}'],
        stepSignatures: ['A∪B={1,2,3}'],
        weakNodeId: 'set-operations',
        reason: '求并集的补集时停在中间结果，漏掉了最后的补集运算',
        evidence: '{1,2,3} 确实是 A∪B，但题目要求它在 U 中的补集，还需排除 1、2、3 并保留 4、5。',
        stepEvidence: 'A∪B={1,2,3} 这一步是对的，但题目还要求它在 U 中的补集；还差最后的 U\\(A∪B)={4,5}。',
        correction: '在 A∪B={1,2,3} 后继续计算 U\\(A∪B)={4,5}。',
        terminalOnly: true,
        probe: '题目最后要求的是 A∪B，还是 A∪B 在 U 中的补集？',
        steps: [
          '把复合运算拆成两步：先算括号内并集，再关于全集取补集。',
          '从 U={1,2,3,4,5} 中删去 1、2、3，逐项核对剩余元素。',
          '追问：设 U={1,2,3,4,5}、A={1,2}、B={2,4}，求 A∪B 在 U 中的补集。',
        ],
        variant: {
          stem: '设 U={1,2,3,4,5,6}，A={1,2,3}，B={2,3,4}，则 U\\(A∪B) 是哪一个？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '{2,3}', explanation: '这是 A∩B，不是并集的补集。' },
            { id: 'b', text: '{5,6}', explanation: '正确，A∪B={1,2,3,4}，全集中余下 5、6。' },
            { id: 'c', text: '{1,4,5,6}', explanation: '这是 U\\(A∩B)，把交集与并集弄反了。' },
          ],
        },
      },
      {
        id: 'trial-union-as-intersection',
        answers: ['{2}', 'A∩B={2}'],
        stepSignatures: ['A∩B={2}'],
        weakNodeId: 'set-operations',
        reason: '求并集时把并集误作交集，只保留了公共元素',
        evidence: 'A 与 B 的公共元素只有 2，因此 {2} 对应 A∩B，而不是 A∪B。并集还应包含 1、3。',
        stepEvidence: '你的草稿只保留了公共元素 2；A∪B 应包含属于 A 或 B 的所有元素，即 1、2、3。',
        correction: 'A∪B={1,2,3}，再取补集得到 U\\(A∪B)={4,5}。',
        steps: [
          '复习并集与交集的定义，区分为“属于 A 或 B”和“同时属于 A、B”。',
          '按 1、2、3 的顺序检查每个元素是否至少属于一个集合，写出 A∪B。',
          '追问：设 A={1,3,5}、B={2,3,6}，求 A∪B 并说明为什么 3 只写一次。',
        ],
        variant: {
          stem: '设 A={1,3,5}，B={2,3,6}，则 A∪B 是哪一个？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '{3}', explanation: '这是 A∩B，只保留了公共元素。' },
            { id: 'b', text: '{1,2,3,5,6}', explanation: '正确，收录两个集合的全部元素并将 3 去重。' },
            { id: 'c', text: '{1,2,3,4,5,6}', explanation: '4 不属于 A 或 B，不应写入并集。' },
          ],
        },
      },
      {
        id: 'trial-complement-of-intersection',
        answers: ['{1,3,4,5}'],
        stepSignatures: ['U\\{2}={1,3,4,5}', 'U\\(A∩B)={1,3,4,5}'],
        weakNodeId: 'set-operations',
        reason: '取补集时排除了交集，而不是先求并集',
        evidence: 'U\\{2}={1,3,4,5} 对应的是 U\\(A∩B)，而题目要求 U\\(A∪B)；应先求 A∪B={1,2,3}。',
        stepEvidence: '你的草稿排除了 2，这是交集；题目要求并集的补集，应先写出 A∪B={1,2,3}。',
        correction: '先求 A∪B={1,2,3}，再取补集得到 {4,5}。',
        steps: [
          '先确认括号内是并集 A∪B，而不是交集 A∩B。',
          '写出 A∪B={1,2,3}，再从 U 中删去 1、2、3。',
          '追问：沿用本题数据，分别写出 U\\(A∪B) 与 U\\(A∩B)，并说明区别。',
        ],
        variant: {
          stem: '设 U={1,2,3,4,5}，A={1,2}，B={2,3}，则 U\\(A∩B) 是哪一个？',
          correctOptionId: 'a',
          options: [
            { id: 'a', text: '{1,3,4,5}', explanation: '正确，A∩B={2}，在 U 中排除 2。' },
            { id: 'b', text: '{4,5}', explanation: '这是 U\\(A∪B)，取错了集合。' },
            { id: 'c', text: '{1,2,3}', explanation: '这是 A∪B，还没有取补集。' },
          ],
        },
      },
      {
        id: 'trial-complement-missing-elements',
        answers: ['{5}'],
        stepSignatures: [],
        weakNodeId: 'set-operations',
        reason: '补集运算漏掉了集合中的部分元素',
        evidence: '{5} 只保留了 U 中剩余的 5；A∪B={1,2,3}，从 U={1,2,3,4,5} 中删去 1、2、3 后还应保留 4。',
        stepEvidence: '你的补集只写出了 5；U 中删去 A∪B 后还应保留 4。',
        correction: 'U\\(A∪B)=U\\{1,2,3}={4,5}：4 和 5 都要保留。',
        probe: '从 U 中删去 A∪B 后，还剩哪些元素？',
        steps: [
          '先写出 A∪B={1,2,3}，确认要从 U 中删去的全部元素。',
          '从 U={1,2,3,4,5} 中逐个删去 1、2、3，剩下 4 和 5。',
          '追问：若 U={1,2,3,4,5,6}、A={1,2}、B={2,4}，求 A∪B 在 U 中的补集。',
        ],
        variant: {
          stem: '设 U={1,2,3,4,5,6}，A={1,2,3}，B={2,4,5}，则 U\\(A∪B) 是哪一个？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '{5,6}', explanation: '多保留了 5；5 属于 B，应从 U 中删去。' },
            { id: 'b', text: '{6}', explanation: '正确，A∪B={1,2,3,4,5}，全集中只剩 6。' },
            { id: 'c', text: '{1,3,4,5,6}', explanation: '这是 U\\(A∩B)，把交集与并集弄反了。' },
          ],
        },
      },
    ],
  },
};

export const trialQuestionRules: Record<string, QuestionRule> = Object.fromEntries(
  Object.entries(rawTrialRules).map(([questionId, rule]) => [
    questionId,
    {
      ...rule,
      correctAnswers: [...new Set(rule.correctAnswers.map(normalizeAnswer))],
      errorPatterns: normalizePatterns(rule.errorPatterns),
    },
  ]),
);

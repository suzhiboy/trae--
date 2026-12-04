import type { ErrorPattern, QuestionRule } from '../types';
import { normalizeAnswer } from '../engine/normalize';
import { trialQuestionRules } from './trialRules';

const rawRules: Record<string, QuestionRule> = {
  'set-union-basic': {
    targetNodeId: 'set-operations',
    correctAnswers: ['{1,2,3,4}', '1,2,3,4', 'A∪B={1,2,3,4}'],
    correctEvidence: 'A∪B 包含属于 A 或 B 的所有元素，去重后得到 {1,2,3,4}。',
    errorPatterns: [
      {
        id: 'union-confused-with-intersection',
        answers: ['{2}', 'A∪B={2}'],
        stepSignatures: ['A∪B={2}', '取A与B的公共元素得到{2}'],
        weakNodeId: 'set-operations',
        reason: '求并集时把并集误作交集，只保留了公共元素',
        evidence: 'A 与 B 的公共元素只有 2，因此 {2} 对应 A∩B，而不是 A∪B。并集还应包含 1、3、4。',
        correction: 'A∪B={1,2,3,4}：列出属于 A 或 B 的所有元素，再去重。',
        steps: [
          '复习并集与交集的定义，区分为“属于 A 或 B”和“同时属于 A、B”。',
          '按 1、2、3、4 的顺序检查每个元素是否至少属于一个集合，写出 A∪B。',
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
        id: 'union-confused-with-complement',
        answers: ['{5}', 'A∪B={5}'],
        stepSignatures: ['U\\{1,2,3,4}={5}', 'A∪B=U\\{1,2,3,4}={5}'],
        weakNodeId: 'set-operations',
        reason: '求并集时又多做了一次关于全集 U 的补集运算',
        evidence: '{5}=U\\{1,2,3,4} 是 A∪B 在 U 中的补集，并不是题目要求的 A∪B。',
        stepEvidence: 'U\\{1,2,3,4}={5} 本身算对了，但题目只要求 A∪B；这一步多做了一次补集。',
        correction: '先求 A∪B={1,2,3,4}；只有题目要求补集时才继续得到 U\\(A∪B)={5}。',
        terminalOnly: true,
        probe: '本题最后要求的是 A∪B，还是 A∪B 在 U 中的补集？',
        steps: [
          '复习并集和补集的不同运算目标，先确认本题最后要求的是哪一个集合。',
          '直接写出 A∪B={1,2,3,4}，不要把全集 U 中剩余的元素当作并集。',
          '追问：沿用本题数据，分别写出 A∪B 和它在 U 中的补集。',
        ],
        variant: {
          stem: '设 U={1,2,3,4,5}，A={1,2}，B={2,3}，则 U\\(A∪B) 是哪一个？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '{1,2,3}', explanation: '这是 A∪B，还没有关于 U 取补集。' },
            { id: 'b', text: '{2}', explanation: '这是 A∩B，不符合所求。' },
            { id: 'c', text: '{4,5}', explanation: '正确，A∪B={1,2,3}，全集中余下 4、5。' },
          ],
        },
      },
    ],
  },
  'set-complement-intersection': {
    targetNodeId: 'set-operations',
    correctAnswers: ['{1,2,5,6}', '1,2,5,6'],
    correctEvidence: 'A∩B={3,4}，所以它在 U 中的补集为 U\\{3,4}={1,2,5,6}。',
    errorPatterns: [
      {
        id: 'complement-after-intersection-omitted',
        answers: ['{3,4}', 'A∩B={3,4}'],
        stepSignatures: ['A∩B={3,4}', '答案为A∩B={3,4}'],
        weakNodeId: 'set-operations',
        reason: '求交集的补集时停在中间结果，漏掉了最后的补集运算',
        evidence: '{3,4} 确实是 A∩B，但题目要求它在 U 中的补集，还需排除 3、4 并保留 1、2、5、6。',
        stepEvidence: 'A∩B={3,4} 这一步是对的，但题目还要求它在 U 中的补集；还差最后的 U\\(A∩B)={1,2,5,6}。',
        correction: '在 A∩B={3,4} 后继续计算 U\\(A∩B)={1,2,5,6}。',
        terminalOnly: true,
        probe: '题目最后要求的是 A∩B，还是 A∩B 在 U 中的补集？',
        steps: [
          '把复合运算拆成两步：先算括号内交集，再关于全集取补集。',
          '从 U={1,2,3,4,5,6} 中删去 3、4，逐项核对剩余元素。',
          '追问：设 U={1,2,3,4,5}、A={1,2}、B={2,3}，求 A∩B 在 U 中的补集。',
        ],
        variant: {
          stem: '设 U={1,2,3,4,5,6}，A={1,2,3}，B={2,3,4}，则 U\\(A∩B) 是哪一个？',
          correctOptionId: 'a',
          options: [
            { id: 'a', text: '{1,4,5,6}', explanation: '正确，A∩B={2,3}，在 U 中排除 2、3。' },
            { id: 'b', text: '{2,3}', explanation: '这只是 A∩B，漏掉了补集运算。' },
            { id: 'c', text: '{5,6}', explanation: '这是 U\\(A∪B)，不是交集的补集。' },
          ],
        },
      },
      {
        id: 'complement-de-morgan-confused',
        answers: ['{6}', '(U\\A)∩(U\\B)={6}'],
        stepSignatures: ['(U\\A)∩(U\\B)={6}', 'U\\(A∩B)=(U\\A)∩(U\\B)={6}'],
        weakNodeId: 'set-operations',
        reason: '使用德摩根律时混淆了交集的补集与并集的补集',
        evidence: '(U\\A)∩(U\\B)=U\\(A∪B)={6}，而所求是 U\\(A∩B)，应转换为 (U\\A)∪(U\\B)。',
        correction: 'U\\(A∩B)=(U\\A)∪(U\\B)={1,2,5,6}。',
        steps: [
          '复习德摩根律：交集的补集等于补集的并集，并集的补集等于补集的交集。',
          '分别写 U\\A={5,6}、U\\B={1,2,6}，再取两者的并集。',
          '追问：沿用本题数据，计算 U\\(A∪B)，并比较它与 U\\(A∩B) 的区别。',
        ],
        variant: {
          stem: '设 U={1,2,3,4,5,6}，A={1,2}，B={2,3}，则 (U\\A)∩(U\\B) 是哪一个？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '{1,4,5,6}', explanation: '这是 (U\\A)∪(U\\B)，运算了并集而非交集。' },
            { id: 'b', text: '{4,5,6}', explanation: '正确，它等于 U\\(A∪B)，A∪B={1,2,3}。' },
            { id: 'c', text: '{2}', explanation: '2 属于 A 和 B，不可能属于 U\\A 或 U\\B。' },
          ],
        },
      },
    ],
  },
  'function-negative-input': {
    targetNodeId: 'function-value',
    correctAnswers: ['6', 'f(-1)=6'],
    correctEvidence: 'f(-1)=(-1)²-2×(-1)+3=1+2+3=6，代入后 -2x 的值为 +2。',
    stepModel: {
      kind: 'function-substitution',
      left: 'f(-1)',
      expectedValue: 6,
      arithmeticPatternId: 'final-addition-error',
      arithmeticHint: '1+2+3=6，不是 2；代入本身可能正确，出错的是最后的加法。',
      terms: [
        {
          value: 1,
          label: '平方项',
          patternId: 'negative-square-sign',
          hint: '(-1)²=1，不是 -1。',
        },
        {
          value: 2,
          label: '一次项',
          patternId: 'negative-linear-term-sign',
          hint: '-2×(-1)=+2，不是 -2。',
        },
        {
          value: 3,
          label: '常数项',
          patternId: 'final-addition-error',
          hint: '常数项 +3 应保留，最后再合并。',
        },
      ],
    },
    probeModel: {
      kind: 'function-probe',
      stages: [
        {
          id: 'linear-term',
          kind: 'product',
          question: '把 x=-1 代入后，-2x 这一项是多少？可以写出你的算式。',
          expression: '-2×(-1)',
          expected: 2,
          wrongPatternId: 'negative-linear-term-sign',
          nextStageId: 'final-sum',
          hint: '把 -2 与 -1 相乘：先算 2×1，再判断两个负号相乘的符号。',
        },
        {
          id: 'final-sum',
          kind: 'sum',
          question: '你当时把哪几个数相加，得到多少？',
          expression: '1+2+3',
          expected: 6,
          wrongPatternId: 'final-addition-error',
          nextStageId: null,
          hint: '把代入后的三项按顺序相加，并写成“左边=右边”的等式。',
        },
      ],
    },
    errorPatterns: [
      {
        id: 'negative-linear-term-sign',
        answers: ['2', 'f(-1)=2'],
        stepSignatures: ['f(-1)=1-2+3', 'f(-1)=(-1)^2-2+3'],
        weakNodeId: 'function-value',
        reason: '负数代入函数时，一次项的符号处理有误',
        evidence: '如果代入 x=-1 后仍把 -2x 算成 -2，就会得到 1-2+3=2，与本次错答吻合。该模式只是错因假设，仍需结合代入过程确认。',
        stepEvidence: '你的草稿把 -2×(-1) 写成了 -2；一次项应为 +2，代入式应是 1+2+3。',
        correction: 'f(-1)=(-1)²-2×(-1)+3=1+2+3=6，关键是 -2×(-1)=+2。',
        probe: '你代入后，-2x 这一项是多少？',
        steps: [
          '复习函数值求解，把 x=-1 用括号代入解析式的每一个 x。',
          '单独计算 -2×(-1)=+2，再按顺序合并 1+2+3。',
          '追问：若 p(x)=x²-5x+2，求 p(-2)，并写出 -5x 代入后的符号。',
        ],
        variant: {
          stem: '已知 p(x)=x²-5x+2，则 p(-2) 等于多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '-4', explanation: '这是把 -5×(-2) 错算为 -10 后得到的 4-10+2。' },
            { id: 'b', text: '8', explanation: '这是把平方项 (-2)² 错算为 -4 后得到的 -4+10+2。' },
            { id: 'c', text: '16', explanation: '正确，p(-2)=4+10+2=16。' },
          ],
        },
      },
      {
        id: 'negative-square-sign',
        answers: ['4', 'f(-1)=4'],
        stepSignatures: ['f(-1)=-1+2+3', 'f(-1)=-1-2×(-1)+3'],
        weakNodeId: 'function-value',
        reason: '求函数值时把负数的平方误算为负数',
        evidence: '把 (-1)² 误算成 -1、同时把 -2×(-1) 算成 +2，会得到 -1+2+3=4；实际上 (-1)²=1。',
        stepEvidence: '你的草稿把 (-1)² 写成了 -1；平方项应为 1，代入式应是 1+2+3。',
        correction: '先算 (-1)²=1，再算 -2×(-1)=2，所以 f(-1)=1+2+3=6。',
        probe: '你代入后，(-1)² 这一项是多少？',
        steps: [
          '区分 (-a)² 与 -a²：前者的底数是 -a，平方结果非负。',
          '把平方项与一次项分别计算为 1 和 2，最后加上常数项 3。',
          '追问：若 h(x)=2x²+3x-1，求 h(-1)，并分别写出两项的值。',
        ],
        variant: {
          stem: '已知 h(x)=2x²+3x-1，则 h(-1) 等于多少？',
          correctOptionId: 'a',
          options: [
            { id: 'a', text: '-2', explanation: '正确，h(-1)=2-3-1=-2。' },
            { id: 'b', text: '-6', explanation: '这是把 2×(-1)² 错算为 -2 后得到的结果。' },
            { id: 'c', text: '4', explanation: '这是把一次项 3×(-1) 的符号也弄反后得到的结果。' },
          ],
        },
      },
      {
        id: 'final-addition-error',
        answers: ['2', 'f(-1)=2'],
        stepSignatures: ['1+2+3=2', 'f(-1)=1+2+3=2'],
        weakNodeId: 'function-value',
        reason: '代入正确，但最后的加法计算有误',
        evidence: '如果已经写出 1+2+3，却把和算成 2，说明符号处理可能正确，出错的是最后的加法。该模式只是错因假设，仍需结合计算过程确认。',
        stepEvidence: '你的代入式 1+2+3 是正确的，但 1+2+3=6，不是 2；出错的是最后的加法。',
        correction: 'f(-1)=1+2+3=6：先算 1+2=3，再加 3 得到 6。',
        probe: '代入后 1+2+3，你最后算出的和是多少？',
        steps: [
          '先确认代入式：f(-1)=(-1)²-2×(-1)+3=1+2+3。',
          '按从左到右计算 1+2=3，再加 3 得到 6。',
          '追问：若 h(x)=x²+3x+2，求 h(-1)，先写代入式再算最后的加法。',
        ],
        variant: {
          stem: '已知 h(x)=x²+3x+2，则 h(-1) 等于多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '6', explanation: '这是把 3×(-1) 错算为 +3 后得到的 1+3+2。' },
            { id: 'b', text: '2', explanation: '1-3=-2，再加 2 得 0；得到 2 说明最后的加法需要检查。' },
            { id: 'c', text: '0', explanation: '正确，h(-1)=1-3+2=0。' },
          ],
        },
      },
    ],
  },
  'quadratic-equation-roots': {
    targetNodeId: 'quadratic-equation',
    correctAnswers: [
      'x=2,x=3',
      'x=3,x=2',
      '2,3',
      '3,2',
      'x1=2,x2=3',
      'x1=3,x2=2',
      '{2,3}',
      '{3,2}',
    ],
    correctEvidence: 'x²-5x+6=(x-2)(x-3)，所以 x=2 或 x=3；两根之和为 5、两根之积为 6。',
    errorPatterns: [
      {
        id: 'factorization-sign-reversed',
        answers: [
          'x=-2,x=-3',
          'x=-3,x=-2',
          '-2,-3',
          '-3,-2',
          'x1=-2,x2=-3',
          'x1=-3,x2=-2',
          '{-2,-3}',
          '{-3,-2}',
        ],
        stepSignatures: ['(x+2)(x+3)=0', 'x^2-5x+6=(x+2)(x+3)'],
        weakNodeId: 'quadratic-equation',
        reason: '一元二次方程求根时，可能混淆了因式分解中的符号',
        evidence: '把原式误分解为 (x+2)(x+3) 会得到 -2、-3，但展开后是 x²+5x+6，并非原多项式。错答与该路径吻合，仍需结合分解步骤确认。',
        correction: 'x²-5x+6=(x-2)(x-3)，所以正确根为 x=2 或 x=3。',
        steps: [
          '复习因式分解，寻找和为 -5、积为 6 的两个数 -2 和 -3。',
          '写出 (x-2)(x-3)，重新展开检查是否等于 x²-5x+6。',
          '追问：用因式分解求 x²-7x+12=0 的根，并用两根之和、之积检查。',
        ],
        variant: {
          stem: '方程 x²-7x+12=0 的根是哪一组？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: 'x=-3 或 x=-4', explanation: '它们对应 (x+3)(x+4)=x²+7x+12，一次项符号不符。' },
            { id: 'b', text: 'x=3 或 x=4', explanation: '正确，x²-7x+12=(x-3)(x-4)。' },
            { id: 'c', text: 'x=2 或 x=6', explanation: '虽然乘积为 12，但对应一次项是 -8x，不是 -7x。' },
          ],
        },
      },
      {
        id: 'equation-coefficients-altered',
        answers: ['1,5', '5,1', 'x=1,x=5', 'x=5,x=1', 'x1=1,x2=5', '{1,5}'],
        stepSignatures: ['x^2-5x+6=x^2-6x+5=(x-1)(x-5)', 'x^2-6x+5=(x-1)(x-5)'],
        weakNodeId: 'quadratic-equation',
        reason: '因式分解前擅自改变了原方程的一次项系数和常数项',
        evidence: 'x²-6x+5=(x-1)(x-5) 的确给出 1、5，但它不等于 x²-5x+6，不能替换原方程求解。',
        correction: '保持 x²-5x+6 不变，分解为 (x-2)(x-3)，得到根 2、3。',
        steps: [
          '先逐项抄准原方程，因式分解前后检查二次项、一次项和常数项。',
          '展开候选因式并与 x²-5x+6 比较，不能为了凑因式改变题目。',
          '追问：解 x²-6x+8=0，并通过展开因式检查根为哪两个数。',
        ],
        variant: {
          stem: '方程 x²-6x+8=0 的根是哪一组？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: 'x=1 或 x=8', explanation: '它们对应 x²-9x+8=0，改变了原方程一次项。' },
            { id: 'b', text: 'x=-2 或 x=-4', explanation: '它们对应 x²+6x+8=0，一次项符号不符。' },
            { id: 'c', text: 'x=2 或 x=4', explanation: '正确，x²-6x+8=(x-2)(x-4)。' },
          ],
        },
      },
    ],
  },
  'same-base-powers': {
    targetNodeId: 'power-rules',
    correctAnswers: ['a^7'],
    correctEvidence: '同底数幂相乘，底数不变、指数相加：a³·a⁴=a^(3+4)=a^7。',
    errorPatterns: [
      {
        id: 'powers-exponents-multiplied',
        answers: ['a^12'],
        stepSignatures: ['a^3*a^4=a^(3*4)', 'a³·a⁴=a^(3×4)'],
        weakNodeId: 'power-rules',
        reason: '同底数幂相乘时，可能把指数相加误用为指数相乘',
        evidence: '指数 3×4=12 恰好得到 a^12；但 a³·a⁴ 表示 3 个 a 与 4 个 a 相乘，共 7 个 a。仅凭结果仍需结合列式确认。',
        correction: 'a³·a⁴=a^(3+4)=a^7，同底数幂相乘时指数相加。',
        steps: [
          '复习幂的意义，把 a³·a⁴ 展开为 (a·a·a)·(a·a·a·a)。',
          '归纳同底数幂乘法法则：底数不变，指数相加，而不是相乘。',
          '追问：计算 a²·a⁵，并用展开式解释为什么结果是 a^7。',
        ],
        variant: {
          stem: '化简 a²·a⁵，正确结果是什么？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: 'a^10', explanation: '这是把指数 2 与 5 相乘，法则用错。' },
            { id: 'b', text: 'a^7', explanation: '正确，同底数幂相乘，指数为 2+5=7。' },
            { id: 'c', text: '(2a)^7', explanation: '底数 a 不应变成 2a，指数也不能这样处理。' },
          ],
        },
      },
      {
        id: 'powers-bases-added',
        answers: ['(2a)^7'],
        stepSignatures: ['a^3*a^4=(a+a)^(3+4)=(2a)^7', 'a³·a⁴=(a+a)^(3+4)=(2a)^7'],
        weakNodeId: 'power-rules',
        reason: '同底数幂相乘时误把底数相加，改变了原式的底数',
        evidence: 'a+a=2a，但 a³·a⁴ 的每个因式底数始终是 a；把底数写成 2a 会额外引入因子 2^7。',
        correction: '底数保持 a 不变，只把指数相加：a³·a⁴=a^7，而不是 (2a)^7。',
        steps: [
          '将乘法式展开，观察全部 7 个因数都是 a，而不是 2a。',
          '复述法则“底数不变，指数相加”，并与系数相加的运算区分。',
          '追问：化简 x²·x³，说明底数是否改变以及指数怎样计算。',
        ],
        variant: {
          stem: '化简 x²·x³，正确结果是什么？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '(2x)^5', explanation: '底数不能由 x 改为 2x，这会改变原式的值。' },
            { id: 'b', text: 'x^6', explanation: '这是把指数 2 与 3 相乘，应该相加。' },
            { id: 'c', text: 'x^5', explanation: '正确，底数 x 不变，指数 2+3=5。' },
          ],
        },
      },
    ],
  },
  'logarithm-evaluation': {
    targetNodeId: 'log-definition',
    correctAnswers: ['3', 'log_2(8)=3', 'log2(8)=3', 'log28=3'],
    correctEvidence: '设 log₂8=x，则 2^x=8=2³，所以 x=3。',
    errorPatterns: [
      {
        id: 'log-as-division',
        answers: ['4', 'log_2(8)=4', 'log2(8)=4', 'log28=4'],
        stepSignatures: ['log28=8/2=4', 'log₂8=8÷2=4'],
        weakNodeId: 'log-definition',
        reason: '对数求值时，可能把对数误解为真数除以底数',
        evidence: '8÷2=4 与本次错答吻合；但 log₂8 要寻找的是“2 的多少次方等于 8”，不是做除法。该解释仍需结合转化步骤确认。',
        correction: '设 log₂8=x，则 2^x=8=2³，所以 x=3。',
        steps: [
          '复习对数定义，把 log₂8=x 转化为指数式 2^x=8。',
          '将 8 写成 2³，比较底数相同的指数得到 x=3。',
          '追问：计算 log₃9，先写出对应的指数式，再给出结果。',
        ],
        variant: {
          stem: 'log₂16 的值是多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '8', explanation: '这是 16÷2，把对数误作除法。' },
            { id: 'b', text: '2', explanation: '2²=4，并不等于 16。' },
            { id: 'c', text: '4', explanation: '正确，因为 2^4=16。' },
          ],
        },
      },
      {
        id: 'log-as-exponentiation',
        answers: ['256', 'log_2(8)=256', 'log2(8)=256', 'log28=256'],
        stepSignatures: ['log28=2^8=256', 'log₂8=2^8=256'],
        weakNodeId: 'log-definition',
        reason: '对数求值时误把真数当成指数，计算了 2 的 8 次方',
        evidence: '2^8=256 是乘方运算，而 log₂8 是求未知指数 x 使 2^x=8，两者的运算方向不同。',
        correction: '由 8=2³ 可知未知指数是 3，所以 log₂8=3，而不是 2^8=256。',
        steps: [
          '用“底数的多少次方等于真数”读出对数式，明确未知数在指数位置。',
          '把 log₂8=x 写成 2^x=8，再将 8 化为 2³。',
          '追问：计算 log₃27，写出对应指数式并避免计算 3^27。',
        ],
        variant: {
          stem: 'log₃27 的值是多少？',
          correctOptionId: 'a',
          options: [
            { id: 'a', text: '3', explanation: '正确，因为 3³=27。' },
            { id: 'b', text: '9', explanation: '这是 27÷3，不是所求的指数。' },
            { id: 'c', text: '27', explanation: '对数值是使 3 的该次方等于 27 的指数，不是真数本身。' },
          ],
        },
      },
    ],
  },
  'radian-conversion': {
    targetNodeId: 'radian-measure',
    correctAnswers: ['5π/6', '5pi/6', '(5/6)π'],
    correctEvidence: '180°=π 弧度，所以 150°=150×π/180=5π/6。',
    errorPatterns: [
      {
        id: 'radian-pi-omitted',
        answers: ['5/6', '150°=5/6'],
        stepSignatures: ['150°=150/180=5/6', '150°=150÷180=5/6'],
        weakNodeId: 'radian-measure',
        reason: '角度化弧度时漏乘了 π',
        evidence: '150÷180=5/6 只算出了 150° 占平角的比例，弧度值还应乘 π，得到 5π/6。',
        correction: '150°=(150/180)×π=5π/6，不能只写比例 5/6。',
        steps: [
          '记住换算关系 180°=π 弧度，因此 1°=π/180 弧度。',
          '用角度数乘 π/180，并约分 150π/180 为 5π/6。',
          '追问：把 60° 化为弧度，检查结果中是否保留了 π。',
        ],
        variant: {
          stem: '60° 化为弧度是多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '1/3', explanation: '这只是 60/180 的比例，漏乘了 π。' },
            { id: 'b', text: 'π/3', explanation: '正确，60×π/180=π/3。' },
            { id: 'c', text: '60π', explanation: '应除以 180，不能直接把角度数乘 π。' },
          ],
        },
      },
      {
        id: 'radian-ratio-reversed',
        answers: ['27000/π', '150°=27000/π'],
        stepSignatures: ['150°=150*180/π=27000/π', '150°=150×180/π=27000/π'],
        weakNodeId: 'radian-measure',
        reason: '角度与弧度换算时把乘除比例的方向用反',
        evidence: '150×180/π 对应错误的换算方向；角度化弧度应乘 π/180，而不是乘 180/π。',
        correction: '150°=150×π/180=5π/6；反向从弧度化角度时才乘 180/π。',
        steps: [
          '用等式 180°=π 判断两个换算因子 π/180 与 180/π 各自的用途。',
          '角度化弧度选择 π/180，代入后用 180° 的量纲关系检查结果。',
          '追问：把 90° 化为弧度，再说明弧度化角度应使用哪个因子。',
        ],
        variant: {
          stem: '90° 化为弧度是多少？',
          correctOptionId: 'a',
          options: [
            { id: 'a', text: 'π/2', explanation: '正确，90×π/180=π/2。' },
            { id: 'b', text: '1/2', explanation: '这只是角度占平角的比例，漏乘了 π。' },
            { id: 'c', text: '16200/π', explanation: '这是误用 90×180/π，换算方向相反。' },
          ],
        },
      },
    ],
  },
  'special-angle-sum': {
    targetNodeId: 'special-angle-trig',
    correctAnswers: ['1', 'sin(π/6)+cos(π/3)=1'],
    correctEvidence: 'sin(π/6)=1/2，cos(π/3)=1/2，所以两者之和为 1。',
    errorPatterns: [
      {
        id: 'special-cosine-value-confused',
        answers: ['(1+√3)/2', '1/2+√3/2'],
        stepSignatures: ['sin(π/6)=1/2,cos(π/3)=√3/2', 'cos(π/3)=√3/2'],
        weakNodeId: 'special-angle-trig',
        reason: '特殊角三角函数值记忆混淆，把 cos(π/3) 当成了 √3/2',
        evidence: '√3/2 是 cos(π/6) 的值，而 cos(π/3)=1/2；因此错式会得到 (1+√3)/2。',
        correction: 'sin(π/6)=cos(π/3)=1/2，所以原式=1/2+1/2=1。',
        steps: [
          '复习 30°、45°、60° 的正弦和余弦表，注意正弦与余弦互换的角度。',
          '分别代入 sin(π/6)=1/2、cos(π/3)=1/2，再求和。',
          '追问：计算 sin(π/4)+cos(π/4)，先分别写出两个函数值。',
        ],
        variant: {
          stem: 'sin(π/4)+cos(π/4) 的值是多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '1', explanation: '两个加数都是 √2/2，其和不是 1。' },
            { id: 'b', text: '(1+√3)/2', explanation: '这组数值混入了 30° 或 60° 的函数值。' },
            { id: 'c', text: '√2', explanation: '正确，√2/2+√2/2=√2。' },
          ],
        },
      },
      {
        id: 'trig-sum-angle-subtraction-misused',
        answers: ['√3/2', 'sqrt(3)/2'],
        stepSignatures: ['sin(π/6)+cos(π/3)=cos(π/3-π/6)=√3/2', 'sin(π/6)+cos(π/3)=cos(π/3-π/6)'],
        weakNodeId: 'special-angle-trig',
        reason: '把正弦与余弦之和误套成角度相减的余弦公式',
        evidence: 'sin A+cos B 一般不等于 cos(B-A)；本题两项应分别求值，不能直接相减角度。',
        correction: '分别计算 sin(π/6)=1/2、cos(π/3)=1/2，相加得到 1。',
        steps: [
          '核对三角恒等式的适用结构，不把两个函数值的和随意合并为一个余弦。',
          '回到特殊角定义，分别求两个函数值后做普通加法。',
          '追问：计算 sin(π/6)+cos(π/6)，说明为什么不能只把两个角度相减。',
        ],
        variant: {
          stem: 'sin(π/6)+cos(π/6) 的值是多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '1', explanation: '直接合并角度或把两个值都当成 1/2 都会漏掉 √3 项。' },
            { id: 'b', text: '(1+√3)/2', explanation: '正确，1/2+√3/2=(1+√3)/2。' },
            { id: 'c', text: '√3/2', explanation: '这只是 cos(π/6)，还漏加了 sin(π/6)=1/2。' },
          ],
        },
      },
    ],
  },
  'arithmetic-sequence-term': {
    targetNodeId: 'arithmetic-sequence',
    correctAnswers: ['11', 'a5=11'],
    correctEvidence: '等差数列通项为 aₙ=a₁+(n-1)d，所以 a₅=3+(5-1)×2=11。',
    errorPatterns: [
      {
        id: 'arithmetic-term-n-intervals',
        answers: ['13', 'a5=13'],
        stepSignatures: ['a5=3+5*2=13', 'a₅=3+5×2=13'],
        weakNodeId: 'arithmetic-sequence',
        reason: '使用等差数列通项时，可能把间隔数 n-1 误算为 n',
        evidence: '直接计算 3+5×2 会得到 13，与本次错答吻合；从第 1 项到第 5 项只有 4 个公差间隔。仍需结合项数计算过程确认。',
        correction: 'a₅=a₁+(5-1)d=3+4×2=11，第 1 项到第 5 项有 4 个间隔。',
        steps: [
          '复习数列项与序号，逐项写出 3、5、7、9、11，观察四个间隔。',
          '使用 aₙ=a₁+(n-1)d，代入 a₁=3、n=5、d=2。',
          '追问：等差数列首项为 4、公差为 3，求第 4 项，并说明有几个公差间隔。',
        ],
        variant: {
          stem: '等差数列首项为 4、公差为 3，则第 4 项是多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '16', explanation: '这是 4+4×3，把间隔数误用为 4。' },
            { id: 'b', text: '7', explanation: '这只是首项加一个公差，对应第 2 项。' },
            { id: 'c', text: '13', explanation: '正确，a₄=4+(4-1)×3=13。' },
          ],
        },
      },
      {
        id: 'arithmetic-term-one-interval',
        answers: ['5', 'a5=5'],
        stepSignatures: ['a5=3+2=5', 'a₅=3+2=5'],
        weakNodeId: 'arithmetic-sequence',
        reason: '求第 5 项时只加了一个公差，把项数与公差个数对应错误',
        evidence: '3+2=5 是数列第 2 项；从 a₁ 到 a₅ 应经过 4 次递推，而不是 1 次。',
        correction: '逐项写 3、5、7、9、11，或用 a₅=3+(5-1)×2=11。',
        steps: [
          '从首项开始逐次加公差，并给每一项标注序号，观察 a₂ 与 a₅ 的差别。',
          '使用通项公式时间隔数取 n-1=4，不取 1，也不取 n。',
          '追问：等差数列首项为 2、公差为 4，求第 3 项并逐项列出前 3 项。',
        ],
        variant: {
          stem: '等差数列首项为 2、公差为 4，则第 3 项是多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '6', explanation: '这是第 2 项，只加了一个公差。' },
            { id: 'b', text: '10', explanation: '正确，前 3 项为 2、6、10，或 a₃=2+2×4。' },
            { id: 'c', text: '14', explanation: '这是第 4 项，多加了一个公差。' },
          ],
        },
      },
    ],
  },
  'arithmetic-sequence-sum': {
    targetNodeId: 'arithmetic-sequence',
    correctAnswers: ['40', 's5=40'],
    correctEvidence: 'a₅=2+4×3=14，所以 S₅=5×(2+14)/2=40。',
    errorPatterns: [
      {
        id: 'arithmetic-sum-n-intervals',
        answers: ['47.5', '95/2', 's5=47.5'],
        stepSignatures: ['s5=(5/2)*(2*2+5*3)=47.5', 'S5=(5/2)×(2×2+5×3)=47.5'],
        weakNodeId: 'arithmetic-sequence',
        reason: '使用等差数列求和公式时把 n-1 个间隔误写为 n 个',
        evidence: '公式 Sₙ=n[2a₁+(n-1)d]/2 中应代入 n-1=4；代入 5 会算出 47.5。',
        correction: 'S₅=(5/2)×[2×2+(5-1)×3]=(5/2)×16=40。',
        steps: [
          '复习等差数列前 n 项和公式，区分项数 n 与间隔数 n-1。',
          '也可先求 a₅=14，再用 S₅=5(a₁+a₅)/2 交叉验证。',
          '追问：等差数列首项为 1、公差为 2，求前 4 项和，并用逐项相加验算。',
        ],
        variant: {
          stem: '等差数列首项为 1、公差为 2，前 4 项和是多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '20', explanation: '这是在公式中误用 n=4 作为间隔数得到的 2×(2+4×2)。' },
            { id: 'b', text: '16', explanation: '正确，前 4 项为 1、3、5、7，总和为 16。' },
            { id: 'c', text: '7', explanation: '这是第 4 项，不是前 4 项的和。' },
          ],
        },
      },
      {
        id: 'arithmetic-sum-half-omitted',
        answers: ['80', 's5=80'],
        stepSignatures: ['a5=14,s5=5*(2+14)=80', 'a₅=14,S₅=5×(2+14)=80'],
        weakNodeId: 'arithmetic-sequence',
        reason: '使用首末项求和公式时漏掉了除以 2',
        evidence: 'a₅=14 虽正确，但 Sₙ=n(a₁+aₙ)/2；只算 5×(2+14) 得到 80，是正确和的两倍。',
        correction: 'S₅=5×(2+14)/2=40，与 2+5+8+11+14=40 一致。',
        steps: [
          '把前 n 项和理解为项数乘平均项，平均项是 (首项+末项)/2。',
          '写出 S₅=5×(2+14)/2，并用逐项相加检查结果。',
          '追问：等差数列首项为 2、公差为 2，求前 4 项和并列出这 4 项。',
        ],
        variant: {
          stem: '等差数列首项为 2、公差为 2，前 4 项和是多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '40', explanation: '这是 4×(2+8)，漏掉了除以 2。' },
            { id: 'b', text: '8', explanation: '这是第 4 项，不是前 4 项之和。' },
            { id: 'c', text: '20', explanation: '正确，2+4+6+8=20，也等于 4×(2+8)/2。' },
          ],
        },
      },
    ],
  },
  'classical-probability-coins': {
    targetNodeId: 'classical-probability',
    correctAnswers: ['1/2', '0.5', '50%'],
    correctEvidence: '样本空间为 {正正, 正反, 反正, 反反}，四个结果等可能，其中两个恰好一枚正面，概率为 2/4=1/2。',
    errorPatterns: [
      {
        id: 'coins-counts-not-equiprobable',
        answers: ['1/3'],
        stepSignatures: ['样本为0,1,2枚正面,p=1/3', '样本为0、1、2枚正面，P=1/3'],
        weakNodeId: 'classical-probability',
        reason: '求古典概率时，可能把不等可能的正面个数当作等可能基本结果',
        evidence: '把“0、1、2 枚正面”三种情况直接视为等可能，会得到 1/3；但“恰好一枚正面”包含正反、反正两个基本结果。该假设需结合样本空间确认。',
        correction: '四个等可能结果为正正、正反、反正、反反，其中两个符合，P=2/4=1/2。',
        steps: [
          '复习样本空间，按顺序列出正正、正反、反正、反反四个等可能结果。',
          '使用古典概率公式，有利结果为 2 个，全部结果为 4 个。',
          '追问：掷两枚公平硬币，至少出现一枚正面的概率是多少？先列样本空间再计算。',
        ],
        variant: {
          stem: '掷两枚公平硬币，至少出现一枚正面的概率是多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '1/3', explanation: '0、1、2 枚正面这三种计数结果并非等可能。' },
            { id: 'b', text: '3/4', explanation: '正确，正正、正反、反正三个结果符合，共四个等可能结果。' },
            { id: 'c', text: '1/2', explanation: '这是恰好一枚正面的概率，漏掉了正正。' },
          ],
        },
      },
      {
        id: 'coins-exactly-confused-at-least',
        answers: ['3/4'],
        stepSignatures: ['有利结果为正正,正反,反正,p=3/4', '有利结果为正正、正反、反正，P=3/4'],
        weakNodeId: 'classical-probability',
        reason: '把“恰好一枚正面”误读为“至少一枚正面”',
        evidence: '正正、正反、反对应至少一枚正面，概率为 3/4；恰好一枚正面时不应包含有两枚正面的正正。',
        correction: '有利结果只有正反、反正，P=2/4=1/2；正正不符合“恰好一枚”。',
        steps: [
          '圈出题目中的“恰好”，与“至少”“至多”分别列出允许的正面的数量。',
          '从四个等可能结果中只保留正反、反正，再使用古典概率公式。',
          '追问：掷两枚公平硬币，恰好出现两枚正面的概率是多少？',
        ],
        variant: {
          stem: '掷两枚公平硬币，恰好出现两枚正面的概率是多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '3/4', explanation: '这是至少一枚正面的概率，包含有利结果过多。' },
            { id: 'b', text: '1/2', explanation: '这是恰好一枚正面的概率，不符合两枚正面。' },
            { id: 'c', text: '1/4', explanation: '正确，四个等可能结果中只有正正符合。' },
          ],
        },
      },
    ],
  },
  'classical-probability-die': {
    targetNodeId: 'classical-probability',
    correctAnswers: ['1/3', '2/6'],
    correctEvidence: '六个点数等可能，大于 4 的结果为 5、6，共 2 个，所以概率为 2/6=1/3。',
    errorPatterns: [
      {
        id: 'die-strict-boundary-included',
        answers: ['1/2', '3/6'],
        stepSignatures: ['大于4结果为4,5,6,p=3/6=1/2', '大于4的结果为4、5、6，P=3/6=1/2'],
        weakNodeId: 'classical-probability',
        reason: '把“点数大于 4”误当成“点数大于或等于 4”，多计入了边界值',
        evidence: '4 不满足大于 4；把 4、5、6 都列为有利结果会得到 3/6=1/2，实际只应保留 5、6。',
        correction: '严格大于 4 的点数是 5、6，P=2/6=1/3；若题目为大于等于 4 才包括 4。',
        steps: [
          '区分 > 与 ≥，逐一代入边界值 4 检查它是否满足条件。',
          '列出全部 1 至 6 点，只圈出 5、6，再计算 2/6。',
          '追问：公平六面骰点数大于等于 4 的概率是多少？与严格大于 4 比较。',
        ],
        variant: {
          stem: '掷一枚公平六面骰，点数大于或等于 4 的概率是多少？',
          correctOptionId: 'b',
          options: [
            { id: 'a', text: '1/3', explanation: '这是严格大于 4 的概率，漏掉了边界点数 4。' },
            { id: 'b', text: '1/2', explanation: '正确，有利结果为 4、5、6，共 3 个。' },
            { id: 'c', text: '2/3', explanation: '这是点数小于或等于 4 的概率，事件方向相反。' },
          ],
        },
      },
      {
        id: 'die-complement-event-selected',
        answers: ['2/3', '4/6'],
        stepSignatures: ['有利结果为1,2,3,4,p=4/6=2/3', '有利结果为1、2、3、4，P=4/6=2/3'],
        weakNodeId: 'classical-probability',
        reason: '求点数大于 4 时误选了它的对立事件“不大于 4”',
        evidence: '1、2、3、4 都是不大于 4 的结果，对应概率 2/3；所求事件应选 5、6，而不是其补集。',
        correction: '大于 4 的有利结果为 5、6，P=2/6=1/3；2/3 是不大于 4 的概率。',
        steps: [
          '先写出事件“点数大于 4”及其对立事件“点数小于或等于 4”，避免选反。',
          '直接列举所求的 5、6，也可用 1-P(点数不大于 4)=1-2/3 验证。',
          '追问：公平六面骰点数小于或等于 2 的概率是多少？请直接列举有利结果。',
        ],
        variant: {
          stem: '掷一枚公平六面骰，点数小于或等于 2 的概率是多少？',
          correctOptionId: 'c',
          options: [
            { id: 'a', text: '2/3', explanation: '这是点数大于 2 的概率，选成了对立事件。' },
            { id: 'b', text: '1/2', explanation: '这对应三个有利结果，而小于或等于 2 只有两个。' },
            { id: 'c', text: '1/3', explanation: '正确，有利结果为 1、2，P=2/6=1/3。' },
          ],
        },
      },
    ],
  },
};

function normalizePatterns(patterns: ErrorPattern[]): ErrorPattern[] {
  return patterns.map((pattern) => ({
    ...pattern,
    answers: [...new Set(pattern.answers.map(normalizeAnswer))],
    stepSignatures: [...new Set(pattern.stepSignatures.map(normalizeAnswer))],
  }));
}

export const questionRules: Record<string, QuestionRule> = Object.fromEntries(
  Object.entries(rawRules).map(([questionId, rule]) => [
    questionId,
    {
      ...rule,
      correctAnswers: [...new Set(rule.correctAnswers.map(normalizeAnswer))],
      errorPatterns: normalizePatterns(rule.errorPatterns),
    },
  ]),
);

/** 主题库与试用专用题共用同一套诊断逻辑；试用规则不会进入 questionRules 目录。 */
export function getQuestionRule(questionId: string): QuestionRule | undefined {
  return questionRules[questionId] ?? trialQuestionRules[questionId];
}

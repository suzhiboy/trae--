import type { SetUnionComplementModel } from '../types';
import { normalizeAnswer } from './normalize';

export type SetStepIssueKind =
  | 'union-as-intersection'
  | 'complement-of-intersection'
  | 'complement-mismatch'
  /** 辅助计算的是交集补集，只是漏列了元素；不是把并集取成了交集。 */
  | 'auxiliary-missing'
  /** 学生抄写题干集合时，右侧与题干定义不一致。 */
  | 'named-set-mismatch'
  | 'wrong-value';

export interface SetStepIssue {
  kind: SetStepIssueKind;
  index: number;
  quote: string;
  expected: string;
  actual: string;
  missing: string[];
  extra: string[];
  detail: string;
  patternId: string | null;
}

export interface SetStepCheck {
  index: number;
  quote: string;
  kind: 'complement' | 'partial';
  /** 已经能复算出的片段；用于如实说明核验到了哪一步。 */
  verifiedParts: string[];
  /** 这一行出现、但题干和草稿都没有定义的单个字母符号（如未说明的 C）。 */
  undefinedSymbols: string[];
}

export interface SetStepsAnalysis {
  issue: SetStepIssue | null;
  /** 学生已经写了补集或部分可读等式，但无法完整复算整行。 */
  checkStep: SetStepCheck | null;
  /** 已经逐行复算为真的等式；通用签名匹配不得把这些行标成首错行。 */
  verifiedIndexes: Set<number>;
}

type SetValue = Set<string>;

type SegmentKind =
  | 'literal'
  | 'named'
  | 'union'
  | 'intersection'
  | 'complement-union'
  | 'complement-intersection'
  | 'complement-set';

interface SegmentEvaluation {
  kind: SegmentKind;
  value: SetValue;
  base?: SetValue;
  /** named 片段在题干中的集合名，例如 A、B、U。 */
  name?: string;
}

interface LhsInfo {
  kind: SegmentKind;
  base?: string[];
  name?: string;
}

interface ComputedSets {
  union: string[];
  intersection: string[];
  unionLiteral: string;
  intersectionLiteral: string;
  complementUnionLiteral: string;
  /** 题干模型中的 A、B、U，按归一化名称索引。 */
  named: Map<string, string[]>;
  complementOf: (values: string[]) => string[];
}

function sortElements(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((left, right) => {
    const leftNumber = Number(left);
    const rightNumber = Number(right);
    if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
    return left.localeCompare(right);
  });
}

function setLiteral(values: Iterable<string>): string {
  return `{${sortElements(values).join(',')}}`;
}

function parseSet(text: string): string[] | null {
  const match = /^\{([^{}]*)\}$/.exec(text);
  if (!match) return null;
  const body = match[1].trim();
  if (!body) return [];
  return sortElements(body.split(',').map((item) => item.trim()).filter(Boolean));
}

function setEquals(left: SetValue, right: SetValue): boolean {
  if (left.size !== right.size) return false;
  for (const value of left) if (!right.has(value)) return false;
  return true;
}

function looksLikeComplement(text: string): boolean {
  return text.includes('\\') || /^u\{/.test(text) || /补集|余集/.test(text);
}

function parseLhs(lhs: string, model: SetUnionComplementModel): LhsInfo | null {
  const universe = normalizeAnswer(model.labels.universe);
  const a = normalizeAnswer(model.labels.a);
  const b = normalizeAnswer(model.labels.b);
  const union = `${a}∪${b}`;
  const intersection = `${a}∩${b}`;

  // 学生直接抄写题干集合时，A、B、U 本身也是可复算的集合。
  if (lhs === universe) return { kind: 'named', name: model.labels.universe };
  if (lhs === a) return { kind: 'named', name: model.labels.a };
  if (lhs === b) return { kind: 'named', name: model.labels.b };

  if (lhs === union) return { kind: 'union' };
  if (lhs === intersection) return { kind: 'intersection' };

  const rests: string[] = [];
  if (lhs.startsWith(`${universe}\\`)) rests.push(lhs.slice(universe.length + 1));
  // normalizeAnswer 会把 LaTeX 的 \{ 还原成 {，所以 U\{1,2} 会变成 u{1,2}。
  if (lhs.startsWith(`${universe}{`)) rests.push(lhs.slice(universe.length));

  for (const rest of rests) {
    const unwrapped = rest.startsWith('(') && rest.endsWith(')')
      ? rest.slice(1, -1)
      : rest;
    if (unwrapped === union) return { kind: 'complement-union' };
    if (unwrapped === intersection) return { kind: 'complement-intersection' };
    const base = parseSet(rest);
    if (base) return { kind: 'complement-set', base };
  }
  return null;
}

function evaluateSegment(
  segment: string,
  model: SetUnionComplementModel,
  computed: ComputedSets,
): SegmentEvaluation | null {
  const literal = parseSet(segment);
  if (literal) return { kind: 'literal', value: new Set(literal) };

  const info = parseLhs(segment, model);
  if (!info) return null;

  if (info.kind === 'named' && info.name) {
    const value = computed.named.get(normalizeAnswer(info.name));
    if (!value) return null;
    return { kind: 'named', value: new Set(value), name: info.name };
  }
  if (info.kind === 'union') return { kind: 'union', value: new Set(computed.union) };
  if (info.kind === 'intersection') return { kind: 'intersection', value: new Set(computed.intersection) };
  if (info.kind === 'complement-union') {
    return { kind: 'complement-union', value: new Set(computed.complementOf(computed.union)) };
  }
  if (info.kind === 'complement-intersection') {
    return { kind: 'complement-intersection', value: new Set(computed.complementOf(computed.intersection)) };
  }
  if (info.kind === 'complement-set' && info.base) {
    return {
      kind: 'complement-set',
      value: new Set(computed.complementOf(info.base)),
      base: new Set(info.base),
    };
  }
  return null;
}

function isIntersectionComplement(entry: SegmentEvaluation, computed: ComputedSets): boolean {
  if (entry.kind === 'complement-intersection') return true;
  return entry.kind === 'complement-set'
    && !!entry.base
    && setEquals(entry.base, new Set(computed.intersection))
    && computed.intersectionLiteral !== computed.unionLiteral;
}

export function analyzeSetSteps(
  steps: string[],
  model: SetUnionComplementModel,
): SetStepsAnalysis {
  const universe = sortElements(model.universe);
  const a = sortElements(model.a);
  const b = sortElements(model.b);
  const bSet = new Set(b);
  const union = sortElements([...a, ...b]);
  const intersection = sortElements(a.filter((element) => bSet.has(element)));
  const complementOf = (elements: string[]): string[] => {
    const removed = new Set(elements);
    return sortElements(universe.filter((element) => !removed.has(element)));
  };
  const computed: ComputedSets = {
    union,
    intersection,
    unionLiteral: setLiteral(union),
    intersectionLiteral: setLiteral(intersection),
    complementUnionLiteral: setLiteral(complementOf(union)),
    named: new Map([
      [normalizeAnswer(model.labels.universe), universe],
      [normalizeAnswer(model.labels.a), a],
      [normalizeAnswer(model.labels.b), b],
    ]),
    complementOf,
  };

  const verifiedIndexes = new Set<number>();
  let checkStep: SetStepsAnalysis['checkStep'] = null;

  // 题干给出的集合名，加上学生在草稿里用“C={…}”这类写法定义的辅助集合。
  const definedLabels = new Set([
    normalizeAnswer(model.labels.universe),
    normalizeAnswer(model.labels.a),
    normalizeAnswer(model.labels.b),
  ]);
  for (const step of steps) {
    const [head, ...rest] = normalizeAnswer(step).split('=');
    if (!head || rest.length === 0 || !/^[a-z]$/.test(head)) continue;
    if (parseSet(rest[0] ?? '')) definedLabels.add(head);
  }
  const undefinedSymbolsOf = (segments: string[], evaluations: Array<SegmentEvaluation | null>): string[] =>
    [...new Set(segments.filter(
      (segment, segmentIndex) => !evaluations[segmentIndex]
        && /^[a-z]$/.test(segment)
        && !definedLabels.has(segment),
    ))];

  const makeIssue = (
    kind: SetStepIssueKind,
    index: number,
    quote: string,
    expected: string,
    actual: string,
    detail: string,
    missing: string[] = [],
    extra: string[] = [],
  ): SetStepIssue => ({
    kind,
    index,
    quote,
    expected,
    actual,
    missing,
    extra,
    detail,
    patternId: kind === 'union-as-intersection'
      ? model.unionAsIntersectionPatternId
      : kind === 'complement-of-intersection'
        ? model.complementOfIntersectionPatternId
        : kind === 'complement-mismatch'
          ? model.complementMismatchPatternId
          : null,
  });

  const makeMismatchIssue = (
    lineIndex: number,
    quote: string,
    segments: string[],
    evaluations: Array<SegmentEvaluation | null>,
    baselineIndex: number,
    wrongIndex: number,
  ): SetStepIssue => {
    const baseline = evaluations[baselineIndex]!;
    const wrong = evaluations[wrongIndex]!;
    const expected = setLiteral(baseline.value);
    const actual = setLiteral(wrong.value);
    const segment = segments[wrongIndex];
    const linePrefix = `第 ${lineIndex + 1} 步第 ${wrongIndex + 1} 段 ${segment}`;
    const missing = [...baseline.value].filter((element) => !wrong.value.has(element));
    const extra = [...wrong.value].filter((element) => !baseline.value.has(element));

    // 抄写题干集合：这一行以 A、B 或 U 本身为基准，右侧必须与题干定义一致。
    if (baseline.kind === 'named' && baseline.name) {
      return makeIssue(
        'named-set-mismatch',
        lineIndex,
        quote,
        expected,
        actual,
        `${linePrefix} 与题干中的 ${baseline.name}=${expected} 不一致。`,
        missing,
        extra,
      );
    }

    // 真正用错集合：这一行以所求的 U\(A∪B) 为基准，却把交集补集当成它的结果。
    const baselineIsRequestedComplement = baseline.kind === 'complement-union'
      || (
        baseline.kind === 'complement-set'
        && !!baseline.base
        && setEquals(baseline.base, new Set(computed.union))
      );
    if (baselineIsRequestedComplement && isIntersectionComplement(wrong, computed)) {
      return makeIssue(
        'complement-of-intersection',
        lineIndex,
        quote,
        expected,
        actual,
        `${linePrefix} 复算为 ${actual}，与这一行前面的 ${expected} 不相等；这一行把所求的 U\\(A∪B)=${computed.unionLiteral} 的补集 ${computed.complementUnionLiteral} 换成了交集 A∩B=${computed.intersectionLiteral} 的补集 ${actual}，两者不是同一个集合。`,
      );
    }

    // 辅助计算本身就在求交集补集，只是漏列了元素：不能归入“把并集当交集”。
    if (
      isIntersectionComplement(baseline, computed)
      && missing.length > 0
      && extra.length === 0
    ) {
      return makeIssue(
        'auxiliary-missing',
        lineIndex,
        quote,
        expected,
        actual,
        `${linePrefix} 应为 ${expected}；这一步是对交集补集的辅助计算，当前 ${actual} 漏列了元素 ${missing.join('、')}。题目最终要求的是 U\\(A∪B)=${computed.unionLiteral} 的补集 ${computed.complementUnionLiteral}，请把辅助结果补全。`,
        missing,
      );
    }

    if (
      baseline.kind === 'union'
      && setEquals(wrong.value, new Set(computed.intersection))
      && computed.intersectionLiteral !== computed.unionLiteral
    ) {
      return makeIssue(
        'union-as-intersection',
        lineIndex,
        quote,
        computed.unionLiteral,
        actual,
        `${linePrefix} 把 A∪B 写成了 ${actual}，这个结果等于 A∩B；A∪B 应为 ${computed.unionLiteral}。`,
      );
    }

    if (baseline.kind === 'complement-union' || baseline.kind === 'complement-set') {
      if (missing.length > 0 && extra.length === 0) {
        return makeIssue(
          'complement-mismatch',
          lineIndex,
          quote,
          expected,
          actual,
          `${linePrefix} 应为 ${expected}；当前 ${actual} 漏列了元素 ${missing.join('、')}。`,
          missing,
        );
      }
      return makeIssue(
        'wrong-value',
        lineIndex,
        quote,
        expected,
        actual,
        `${linePrefix} 复算为 ${actual}，与这一行前面的 ${expected} 不相等。`,
        missing,
        extra,
      );
    }

    return makeIssue(
      'wrong-value',
      lineIndex,
      quote,
      expected,
      actual,
      `${linePrefix} 复算为 ${actual}，与这一行前面的 ${expected} 不相等。`,
    );
  };

  for (let index = 0; index < steps.length; index += 1) {
    const quote = steps[index] ?? '';
    const normalized = normalizeAnswer(quote);
    if (!normalized) continue;

    const equalsAt = normalized.indexOf('=');
    if (equalsAt < 0) {
      if (looksLikeComplement(normalized)) {
        checkStep ??= { index, quote, kind: 'complement', verifiedParts: [], undefinedSymbols: [] };
      }
      continue;
    }

    const segments = normalized.split('=');
    if (segments.some((segment) => !segment)) {
      checkStep ??= { index, quote, kind: 'partial', verifiedParts: [], undefinedSymbols: [] };
      continue;
    }

    const evaluations = segments.map((segment) => evaluateSegment(segment, model, computed));
    const parsed = evaluations
      .map((evaluation, segmentIndex) => evaluation ? { evaluation, segmentIndex } : null)
      .filter((entry): entry is { evaluation: SegmentEvaluation; segmentIndex: number } => !!entry);

    if (parsed.length >= 2) {
      const [baseline, ...rest] = parsed;
      const mismatch = rest.find((entry) => !setEquals(entry.evaluation.value, baseline.evaluation.value));
      if (mismatch) {
        return {
          issue: makeMismatchIssue(
            index,
            quote,
            segments,
            evaluations,
            baseline.segmentIndex,
            mismatch.segmentIndex,
          ),
          checkStep,
          verifiedIndexes,
        };
      }
    }

    if (evaluations.some((evaluation) => !evaluation)) {
      const verifiedParts = [...new Set(parsed.map((entry) => setLiteral(entry.evaluation.value)))];
      checkStep ??= {
        index,
        quote,
        kind: looksLikeComplement(normalized) ? 'complement' : 'partial',
        verifiedParts,
        undefinedSymbols: undefinedSymbolsOf(segments, evaluations),
      };
      continue;
    }

    const values = evaluations.map((evaluation) => evaluation!.value);
    const wrong = values.findIndex((value, valueIndex) => valueIndex > 0 && !setEquals(value, values[0]));
    if (wrong === -1) {
      // 包括“多算一次但成立”的交集补集；这里是辅助等式，不是错误行。
      verifiedIndexes.add(index);
      continue;
    }

    return {
      issue: makeMismatchIssue(index, quote, segments, evaluations, 0, wrong),
      checkStep,
      verifiedIndexes,
    };
  }

  return { issue: null, checkStep, verifiedIndexes };
}

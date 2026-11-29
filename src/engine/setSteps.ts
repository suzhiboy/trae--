import type { SetUnionComplementModel } from '../types';
import { normalizeAnswer } from './normalize';

export type SetStepIssueKind =
  | 'union-as-intersection'
  | 'complement-of-intersection'
  | 'complement-mismatch'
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

export interface SetStepsAnalysis {
  issue: SetStepIssue | null;
  /** 学生已经写了补集，但当前无法解析成可复算的集合等式。 */
  checkStep: { index: number; quote: string } | null;
  /** 已经逐行复算为真的等式；通用签名匹配不得把这些行标成首错行。 */
  verifiedIndexes: Set<number>;
}

type LhsInfo =
  | { kind: 'union' }
  | { kind: 'intersection' }
  | { kind: 'complement-union' }
  | { kind: 'complement-intersection' }
  | { kind: 'complement-set'; base: string[] };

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

function looksLikeComplement(text: string): boolean {
  return text.includes('\\') || /^u\{/.test(text) || /补集|余集/.test(text);
}

function parseLhs(lhs: string, model: SetUnionComplementModel): LhsInfo | null {
  const universe = normalizeAnswer(model.labels.universe);
  const a = normalizeAnswer(model.labels.a);
  const b = normalizeAnswer(model.labels.b);
  const union = `${a}∪${b}`;
  const intersection = `${a}∩${b}`;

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
  const unionLiteral = setLiteral(union);
  const intersectionLiteral = setLiteral(intersection);
  const complementOf = (elements: string[]): string[] => {
    const removed = new Set(elements);
    return sortElements(universe.filter((element) => !removed.has(element)));
  };
  const complementUnion = complementOf(union);
  const complementUnionLiteral = setLiteral(complementUnion);

  const verifiedIndexes = new Set<number>();
  let checkStep: SetStepsAnalysis['checkStep'] = null;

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

  for (let index = 0; index < steps.length; index += 1) {
    const quote = steps[index] ?? '';
    const normalized = normalizeAnswer(quote);
    if (!normalized) continue;

    const equalsAt = normalized.indexOf('=');
    if (equalsAt < 0) {
      if (looksLikeComplement(normalized)) checkStep ??= { index, quote };
      continue;
    }

    const lhs = normalized.slice(0, equalsAt);
    const rhsText = normalized.slice(equalsAt + 1);
    const lhsInfo = parseLhs(lhs, model);
    if (!lhsInfo) {
      if (looksLikeComplement(normalized)) checkStep ??= { index, quote };
      continue;
    }

    const actualElements = parseSet(rhsText);
    if (!actualElements) {
      if (lhsInfo.kind.startsWith('complement')) checkStep ??= { index, quote };
      continue;
    }
    const actualLiteral = setLiteral(actualElements);

    if (lhsInfo.kind === 'union') {
      if (actualLiteral === unionLiteral) {
        verifiedIndexes.add(index);
        continue;
      }
      if (actualLiteral === intersectionLiteral && intersectionLiteral !== unionLiteral) {
        return {
          issue: makeIssue(
            'union-as-intersection',
            index,
            quote,
            unionLiteral,
            actualLiteral,
            `第 ${index + 1} 步把 A∪B 写成了 ${actualLiteral}，这个结果等于 A∩B；A∪B 应为 ${unionLiteral}。`,
          ),
          checkStep,
          verifiedIndexes,
        };
      }
      return {
        issue: makeIssue(
          'wrong-value',
          index,
          quote,
          unionLiteral,
          actualLiteral,
          `按已知集合，第 ${index + 1} 步的并集应为 ${unionLiteral}，当前写的是 ${actualLiteral}。`,
        ),
        checkStep,
        verifiedIndexes,
      };
    }

    if (lhsInfo.kind === 'intersection') {
      if (actualLiteral === intersectionLiteral) {
        verifiedIndexes.add(index);
        continue;
      }
      return {
        issue: makeIssue(
          'wrong-value',
          index,
          quote,
          intersectionLiteral,
          actualLiteral,
          `按已知集合，第 ${index + 1} 步的交集应为 ${intersectionLiteral}，当前写的是 ${actualLiteral}。`,
        ),
        checkStep,
        verifiedIndexes,
      };
    }

    if (lhsInfo.kind === 'complement-intersection') {
      return {
        issue: makeIssue(
          'complement-of-intersection',
          index,
          quote,
          unionLiteral,
          actualLiteral,
          `第 ${index + 1} 步算的是 U\\(A∩B)，但题目要求 U\\(A∪B)；应先求 A∪B=${unionLiteral} 再取补集。`,
        ),
        checkStep,
        verifiedIndexes,
      };
    }

    if (lhsInfo.kind === 'complement-set' && setLiteral(lhsInfo.base) === intersectionLiteral) {
      return {
        issue: makeIssue(
          'complement-of-intersection',
          index,
          quote,
          unionLiteral,
          actualLiteral,
          `第 ${index + 1} 步排除了 ${intersectionLiteral}，这是交集的补集；题目要求先求 A∪B=${unionLiteral}，再取补集。`,
        ),
        checkStep,
        verifiedIndexes,
      };
    }

    const expectedElements = lhsInfo.kind === 'complement-union'
      ? complementUnion
      : complementOf(lhsInfo.base);
    const expectedLiteral = setLiteral(expectedElements);
    if (actualLiteral === expectedLiteral) {
      verifiedIndexes.add(index);
      continue;
    }

    const actualSet = new Set(actualElements);
    const expectedSet = new Set(expectedElements);
    const missing = expectedElements.filter((element) => !actualSet.has(element));
    const extra = actualElements.filter((element) => !expectedSet.has(element));
    if (missing.length > 0 && extra.length === 0) {
      return {
        issue: makeIssue(
          'complement-mismatch',
          index,
          quote,
          expectedLiteral,
          actualLiteral,
          `第 ${index + 1} 步的补集应为 ${expectedLiteral}；当前 ${actualLiteral} 漏列了元素 ${missing.join('、')}。`,
          missing,
        ),
        checkStep,
        verifiedIndexes,
      };
    }

    return {
      issue: makeIssue(
        'wrong-value',
        index,
        quote,
        expectedLiteral,
        actualLiteral,
        `按已知集合，第 ${index + 1} 步的补集应为 ${expectedLiteral}，当前写的是 ${actualLiteral}。`,
        missing,
        extra,
      ),
      checkStep,
      verifiedIndexes,
    };
  }

  return { issue: null, checkStep, verifiedIndexes };
}

import type { RefKind, SymbolKind } from './kinds';
import type { GroupNode, Node, TokenNode } from './nodes';
import type { AnalyzedLineRef, Token, TokenKind } from './types';
import { CONFIDENCE } from './confidence';

/**
 * L2：以符号为中心的局部规则。
 *
 * 直接产出 AnalyzedLineRef（置信度默认 0.9），不再走 hint 中转。
 * 语言覆盖了全部标识符时，L2 结果可以直接作为答案；否则交给 L3 合并。
 */

export interface SymbolContext {
  node: TokenNode;
  parent?: GroupNode;
  indexInParent: number;
  prev?: Node;
  next?: Node;
  prevToken?: Token;
  nextToken?: Token;
  ancestors: GroupNode[];
}

export interface LocalCondition {
  parentGroupOpen?: string | string[];
  ancestorGroupOpen?: string | string[];
  prevValue?: string | string[];
  nextValue?: string | string[];
  nextGroupOpen?: string | string[];
  prevGroupOpen?: string | string[];
  prevKind?: TokenKind | TokenKind[];
  nextKind?: TokenKind | TokenKind[];
  position?: 'first' | 'middle' | 'last';
  afterCommaOrOpen?: boolean;
  beforeCommaOrClose?: boolean;
}

export interface LocalSet {
  refType?: RefKind;
  kind?: SymbolKind;
  confidence?: number;
  roles?: RefKind[];
}

export interface LocalRule {
  id: string;
  when: LocalCondition;
  set: LocalSet;
  priority?: number;
}

export interface LocalAnalysis {
  /** L2 直接写出的记录（置信度默认 0.9） */
  refs: AnalyzedLineRef[];
  symbolCount: number;
  matchedCount: number;
  coverage: number;
  fullyCovered: boolean;
}

export interface LocalAnalyzeOptions {
  symbolTokenKinds?: TokenKind[];
}

export const ROLE_PRIORITY: RefKind[] = [
  'declaration',
  'definition',
  'call',
  'construct',
  'implements',
  'extends',
  'type',
  'import',
  'export',
  'write',
  'argument',
  'operand',
  'read',
  'doc',
  'other',
];

function asArray<T>(value: T | T[] | undefined): T[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  return Array.isArray(value) ? value : [value];
}

/** 遍历节点树，收集每个标识符的局部上下文 */
export function collectSymbolContexts(
  nodes: Node[],
  options: LocalAnalyzeOptions = {},
  ancestors: GroupNode[] = [],
  parent?: GroupNode,
): SymbolContext[] {
  const symbolKinds = new Set(options.symbolTokenKinds ?? ['identifier']);
  const out: SymbolContext[] = [];

  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!node) {
      continue;
    }
    if (node.kind === 'group') {
      out.push(...collectSymbolContexts(node.children, options, [...ancestors, node], node));
      continue;
    }
    if (node.kind !== 'token' || !symbolKinds.has(node.token.kind)) {
      continue;
    }

    const prev = nodes[index - 1];
    const next = nodes[index + 1];
    out.push({
      node,
      parent,
      indexInParent: index,
      prev,
      next,
      prevToken: prev?.kind === 'token' ? prev.token : undefined,
      nextToken: next?.kind === 'token' ? next.token : undefined,
      ancestors,
    });
  }

  return out;
}

function matchesOpen(group: Node | undefined, expected: string | string[] | undefined): boolean {
  const values = asArray(expected);
  if (!values) {
    return true;
  }
  if (!group || group.kind !== 'group') {
    return false;
  }
  return values.includes(group.open.value);
}

function matchesTokenValue(token: Token | undefined, expected: string | string[] | undefined): boolean {
  const values = asArray(expected);
  if (!values) {
    return true;
  }
  if (!token) {
    return false;
  }
  return values.includes(token.value);
}

function matchesTokenKind(token: Token | undefined, expected: TokenKind | TokenKind[] | undefined): boolean {
  const values = asArray(expected);
  if (!values) {
    return true;
  }
  if (!token) {
    return false;
  }
  return values.includes(token.kind);
}

/** 条件全部满足才返回 true */
export function matchesCondition(context: SymbolContext, condition: LocalCondition): boolean {
  if (!matchesOpen(context.parent, condition.parentGroupOpen)) {
    return false;
  }

  if (condition.ancestorGroupOpen) {
    const expected = asArray(condition.ancestorGroupOpen) ?? [];
    if (!context.ancestors.some((group) => expected.includes(group.open.value))) {
      return false;
    }
  }

  if (!matchesTokenValue(context.prevToken, condition.prevValue)) {
    return false;
  }
  if (!matchesTokenValue(context.nextToken, condition.nextValue)) {
    return false;
  }
  if (!matchesOpen(context.next, condition.nextGroupOpen)) {
    return false;
  }
  if (!matchesOpen(context.prev, condition.prevGroupOpen)) {
    return false;
  }
  if (!matchesTokenKind(context.prevToken, condition.prevKind)) {
    return false;
  }
  if (!matchesTokenKind(context.nextToken, condition.nextKind)) {
    return false;
  }

  if (condition.position) {
    const last = context.parent ? context.parent.children.length - 1 : 0;
    if (condition.position === 'first' && context.indexInParent !== 0) {
      return false;
    }
    if (condition.position === 'last' && context.indexInParent !== last) {
      return false;
    }
    if (condition.position === 'middle' && (context.indexInParent === 0 || context.indexInParent === last)) {
      return false;
    }
  }

  if (condition.afterCommaOrOpen) {
    const afterComma = context.prevToken?.value === ',';
    const afterOpen = context.indexInParent === 0;
    if (!afterComma && !afterOpen) {
      return false;
    }
  }

  if (condition.beforeCommaOrClose) {
    const beforeComma = context.nextToken?.value === ',';
    const lastIndex = context.parent ? context.parent.children.length - 1 : 0;
    const beforeClose = context.indexInParent === lastIndex;
    if (!beforeComma && !beforeClose) {
      return false;
    }
  }

  return true;
}

function pickRefType(set: LocalSet): RefKind | undefined {
  if (set.refType) {
    return set.refType;
  }
  for (const role of ROLE_PRIORITY) {
    if (set.roles?.includes(role)) {
      return role;
    }
  }
  return set.roles?.[0];
}

/** 对一行的节点树跑 L2 规则，直接产出 refs（默认置信度 0.9） */
export function classifyLocally(
  nodes: Node[],
  rules: LocalRule[],
  options: LocalAnalyzeOptions = {},
): LocalAnalysis {
  const contexts = collectSymbolContexts(nodes, options);
  const refs: AnalyzedLineRef[] = [];
  const sorted = [...rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  let matchedCount = 0;

  for (const context of contexts) {
    let best: LocalRule | null = null;
    for (const rule of sorted) {
      if (!matchesCondition(context, rule.when)) {
        continue;
      }
      if (!best || (rule.priority ?? 0) > (best.priority ?? 0)) {
        best = rule;
      }
    }
    if (!best) {
      continue;
    }

    const refType = pickRefType(best.set);
    if (!refType) {
      continue;
    }
    matchedCount += 1;
    refs.push({
      name: context.node.token.value,
      kind: best.set.kind ?? 'unknown',
      refType,
      start: context.node.start,
      end: context.node.end,
      source: 'syntax',
      confidence: best.set.confidence ?? CONFIDENCE.local,
    });
  }

  const symbolCount = contexts.length;
  return {
    refs,
    symbolCount,
    matchedCount,
    coverage: symbolCount === 0 ? 1 : matchedCount / symbolCount,
    fullyCovered: symbolCount === 0 || matchedCount === symbolCount,
  };
}

/** 便捷入口 */
export function analyzeLocally(
  nodes: Node[],
  rules: LocalRule[],
  options: LocalAnalyzeOptions = {},
): LocalAnalysis {
  return classifyLocally(nodes, rules, options);
}

export type { AnalyzedLineRef };

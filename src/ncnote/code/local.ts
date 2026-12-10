import type { RefKind, SymbolKind } from './kinds';
import type { GroupNode, Node, TokenNode } from './nodes';
import type { AnalyzedLineRef, Token, TokenKind } from './types';
import type { EnclosingScope, ScopeKind } from './scope';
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
  /** 父组前面的兄弟节点（f(x) 里的 f；(*fp)(x) 里是第一个括号组） */
  groupOwner?: Node;
  /** 这一行所在的作用域链（语言层从 scope.ts 传入） */
  enclosingScopes?: EnclosingScope[];
}

/** 语义解析结果（L2 由调用方预先解析并传入，避免引擎里做异步） */
export interface ResolvedSymbolInfo {
  kind?: SymbolKind;
  /** 定义目标就是自身：声明位置，不是引用 */
  isDeclaration?: boolean;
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

  /** 当前符号自身的语义 kind */
  selfKind?: SymbolKind | SymbolKind[];
  /** 当前符号自身是声明位置 */
  selfIsDeclaration?: boolean;
  /** 前一个兄弟符号（必须是 token）的语义 kind */
  prevSymbolKind?: SymbolKind | SymbolKind[];
  /** 父组前面的符号（f(x) 里的 f）的语义 kind */
  groupOwnerKind?: SymbolKind | SymbolKind[];
  /** 父组前面是组（(*fp)(x) / getfn()(args)） */
  groupOwnerIsGroup?: boolean;
  /** 父组前面的符号是声明自身，不是引用 */
  groupOwnerIsDeclaration?: boolean;
  /** 父组是组时，组内第一个标识符/关键字的语义 kind（用于区分强制转换） */
  groupOwnerInnerKind?: SymbolKind | SymbolKind[];
  /** 父组是组时，组内第一个标识符/关键字的字面值（用于内置类型转换） */
  groupOwnerInnerKeyword?: string | string[];
  /** 最近的非 block 作用域（字段/局部变量判断用） */
  nearestScopeKind?: ScopeKind | ScopeKind[];
}

export interface LocalSet {
  refType?: RefKind;
  /** 一个规则需要同时产出多个 refType（例如成员访问 + call） */
  refTypes?: RefKind[];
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
  /** 同步语义解析：调用方应预先解析/缓存；返回 undefined 表示不知道 */
  resolveSymbol?: (node: TokenNode) => ResolvedSymbolInfo | undefined;
  /** 这一行所在的作用域链（用于字段/局部变量判断） */
  enclosingScopes?: EnclosingScope[];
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
  'access',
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
  groupOwner?: Node,
): SymbolContext[] {
  const symbolKinds = new Set(options.symbolTokenKinds ?? ['identifier']);
  const out: SymbolContext[] = [];

  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!node) {
      continue;
    }
    if (node.kind === 'group') {
      // 这个组自己的 owner 是它在兄弟序列里的前一个节点
      const owner = nodes[index - 1];
      out.push(
        ...collectSymbolContexts(
          node.children,
          options,
          [...ancestors, node],
          node,
          owner,
        ),
      );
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
      groupOwner,
      enclosingScopes: options.enclosingScopes,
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

/** 取组内第一个标识符/关键字（跳过运算符、标点、嵌套组的括号本身） */
function firstInnerSymbol(node: Node | undefined): TokenNode | undefined {
  if (!node) {
    return undefined;
  }
  if (node.kind === 'token') {
    if (node.token.kind === 'identifier' || node.token.kind === 'keyword') {
      return node;
    }
    return undefined;
  }
  if (node.kind !== 'group') {
    return undefined;
  }
  for (const child of node.children) {
    const found = firstInnerSymbol(child);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** 最近的非 block 作用域（跳过 if/for/匿名块） */
function nearestSymbolScope(scopes: EnclosingScope[] | undefined): EnclosingScope | undefined {
  if (!scopes) {
    return undefined;
  }
  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index];
    if (scope && scope.kind !== 'block') {
      return scope;
    }
  }
  return undefined;
}

/** 条件全部满足才返回 true */
export function matchesCondition(
  context: SymbolContext,
  condition: LocalCondition,
  resolveSymbol?: (node: TokenNode) => ResolvedSymbolInfo | undefined,
): boolean {
  if (!matchesOpen(context.parent, condition.parentGroupOpen)) {
    return false;
  }

  if (condition.selfKind) {
    const kind = resolveSymbol?.(context.node)?.kind;
    if (!kind || !asArray(condition.selfKind)?.includes(kind)) {
      return false;
    }
  }

  if (condition.selfIsDeclaration !== undefined) {
    const info = resolveSymbol?.(context.node);
    if (!info || Boolean(info.isDeclaration) !== condition.selfIsDeclaration) {
      return false;
    }
  }

  if (condition.prevSymbolKind) {
    if (context.prev?.kind !== 'token') {
      return false;
    }
    const kind = resolveSymbol?.(context.prev)?.kind;
    if (!kind || !asArray(condition.prevSymbolKind)?.includes(kind)) {
      return false;
    }
  }

  if (condition.groupOwnerIsGroup !== undefined) {
    const isGroup = context.groupOwner?.kind === 'group';
    if (isGroup !== condition.groupOwnerIsGroup) {
      return false;
    }
  }

  if (condition.groupOwnerKind) {
    if (context.groupOwner?.kind !== 'token') {
      return false;
    }
    const kind = resolveSymbol?.(context.groupOwner)?.kind;
    if (!kind || !asArray(condition.groupOwnerKind)?.includes(kind)) {
      return false;
    }
  }

  if (condition.groupOwnerIsDeclaration !== undefined) {
    if (context.groupOwner?.kind !== 'token') {
      return false;
    }
    const info = resolveSymbol?.(context.groupOwner);
    if (!info || Boolean(info.isDeclaration) !== condition.groupOwnerIsDeclaration) {
      return false;
    }
  }

  if (condition.groupOwnerInnerKind) {
    if (context.groupOwner?.kind !== 'group') {
      return false;
    }
    const inner = firstInnerSymbol(context.groupOwner);
    const kind = inner ? resolveSymbol?.(inner)?.kind : undefined;
    if (!kind || !asArray(condition.groupOwnerInnerKind)?.includes(kind)) {
      return false;
    }
  }

  if (condition.groupOwnerInnerKeyword) {
    if (context.groupOwner?.kind !== 'group') {
      return false;
    }
    const inner = firstInnerSymbol(context.groupOwner);
    if (!inner || !asArray(condition.groupOwnerInnerKeyword)?.includes(inner.token.value)) {
      return false;
    }
  }

  if (condition.nearestScopeKind) {
    const scope = nearestSymbolScope(context.enclosingScopes);
    if (!scope || !asArray(condition.nearestScopeKind)?.includes(scope.kind)) {
      return false;
    }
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

function pickRefTypes(set: LocalSet): RefKind[] {
  if (set.refTypes && set.refTypes.length > 0) {
    return [...new Set(set.refTypes)];
  }
  const refType = pickRefType(set);
  return refType ? [refType] : [];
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

  // 同一 node 只解析一次；resolver 本身是同步的，异步预解析由调用方负责
  const resolvedCache = new Map<string, ResolvedSymbolInfo | undefined>();
  const resolveSymbol = (node: TokenNode): ResolvedSymbolInfo | undefined => {
    if (resolvedCache.has(node.id)) {
      return resolvedCache.get(node.id);
    }
    const info = options.resolveSymbol?.(node);
    resolvedCache.set(node.id, info);
    return info;
  };

  for (const context of contexts) {
    let best: LocalRule | null = null;
    for (const rule of sorted) {
      if (!matchesCondition(context, rule.when, resolveSymbol)) {
        continue;
      }
      if (!best || (rule.priority ?? 0) > (best.priority ?? 0)) {
        best = rule;
      }
    }
    if (!best) {
      continue;
    }

    const refTypes = pickRefTypes(best.set);
    if (refTypes.length === 0) {
      continue;
    }
    matchedCount += 1;
    for (const refType of refTypes) {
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

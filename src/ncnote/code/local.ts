import type { RefKind, SymbolKind } from './kinds';
import type { GroupNode, Node, TokenNode } from './nodes';
import type { Token, TokenKind, AnalyzedLineRef } from './types';

/**
 * L2：以符号为中心的局部规则。
 *
 * 输入是 L1 的平衡组树；对每个标识符节点计算一次"邻域上下文"，
 * 再按语言给的条件表判定它的角色（call / argument / operand / read / write…）。
 *
 * 定位：L2 是 L3 的前置提示（pre-hint），不是完整解析：
 * - 语言规则覆盖了全部标识符时，可以直接用 hints 出结果，跳过 L3；
 * - 覆盖不全时，L2 只给 hints，L3 负责结构（声明、调用、类型）并覆盖/补充。
 */

export interface SymbolContext {
  node: TokenNode;
  /** 直接父组（没有则为 undefined） */
  parent?: GroupNode;
  /** 在父组 children 里的下标 */
  indexInParent: number;
  /** 兄弟节点（不含自己） */
  prev?: Node;
  next?: Node;
  /** 兄弟节点是 token 时直接给出 */
  prevToken?: Token;
  nextToken?: Token;
  /** 从外到内的祖先组 */
  ancestors: GroupNode[];
}

export interface LocalCondition {
  /** 直接父组的开括号，例如 ['('] */
  parentGroupOpen?: string | string[];
  /** 任意祖先组的开括号 */
  ancestorGroupOpen?: string | string[];
  /** 前一个兄弟 token 的值 */
  prevValue?: string | string[];
  /** 后一个兄弟 token 的值 */
  nextValue?: string | string[];
  /** 后一个兄弟是括号组时，匹配它的开括号 */
  nextGroupOpen?: string | string[];
  /** 前一个兄弟是括号组时，匹配它的开括号 */
  prevGroupOpen?: string | string[];
  prevKind?: TokenKind | TokenKind[];
  nextKind?: TokenKind | TokenKind[];
  position?: 'first' | 'middle' | 'last';
  /** 前一个是逗号，或自己就是组内第一个（等价于"紧跟左括号"） */
  afterCommaOrOpen?: boolean;
  /** 后一个是逗号，或自己就是组内最后一个（等价于"紧跟右括号"） */
  beforeCommaOrClose?: boolean;
}

export interface LocalSet {
  /** 主引用类型；不写则从 roles 里按优先级取第一个 */
  refType?: RefKind;
  kind?: SymbolKind;
  confidence?: number;
  /** 允许一个符号有多个局部角色（例如 argument + operand） */
  roles?: RefKind[];
}

export interface LocalRule {
  id: string;
  when: LocalCondition;
  set: LocalSet;
  /** 数字越大越优先 */
  priority?: number;
}

export interface SymbolHint {
  nodeId: string;
  node: TokenNode;
  refType?: RefKind;
  kind?: SymbolKind;
  confidence: number;
  roles: RefKind[];
  ruleIds: string[];
}

export interface LocalAnalysis {
  hints: Map<string, SymbolHint>;
  /** 参与判定的标识符数量 */
  symbolCount: number;
  /** 有 hint 的标识符数量 */
  hintCount: number;
  /** hintCount / symbolCount，1 表示全覆盖 */
  coverage: number;
  fullyCovered: boolean;
}

export interface LocalAnalyzeOptions {
  /** 哪些 token 算"符号"，默认 identifier */
  symbolTokenKinds?: TokenKind[];
}

/** 角色优先级：同一符号多角色时选第一个作为 refType */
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

/** 对一行的节点树跑 L2 规则，得到每个符号的局部角色 */
export function classifyLocally(
  nodes: Node[],
  rules: LocalRule[],
  options: LocalAnalyzeOptions = {},
): LocalAnalysis {
  const contexts = collectSymbolContexts(nodes, options);
  const hints = new Map<string, SymbolHint>();
  const sorted = [...rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  for (const context of contexts) {
    let best: { rule: LocalRule; hint: SymbolHint } | null = null;

    for (const rule of sorted) {
      if (!matchesCondition(context, rule.when)) {
        continue;
      }
      const refType = pickRefType(rule.set);
      const roles = new Set<RefKind>([
        ...(rule.set.roles ?? []),
        ...(refType ? [refType] : []),
      ]);
      const hint: SymbolHint = {
        nodeId: context.node.id,
        node: context.node,
        refType,
        kind: rule.set.kind,
        confidence: rule.set.confidence ?? 0.6,
        roles: [...roles],
        ruleIds: [rule.id],
      };

      if (!best) {
        best = { rule, hint };
        continue;
      }
      const priority = rule.priority ?? 0;
      const bestPriority = best.rule.priority ?? 0;
      if (priority > bestPriority) {
        best = { rule, hint };
      } else if (priority === bestPriority) {
        // 同优先级：合并角色，保留先命中的主类型
        best.hint.roles = [...new Set([...best.hint.roles, ...hint.roles])];
        best.hint.ruleIds.push(rule.id);
      }
    }

    if (best) {
      hints.set(context.node.id, best.hint);
    }
  }

  const symbolCount = contexts.length;
  const hintCount = hints.size;
  return {
    hints,
    symbolCount,
    hintCount,
    coverage: symbolCount === 0 ? 1 : hintCount / symbolCount,
    fullyCovered: symbolCount === 0 || hintCount === symbolCount,
  };
}

/** hint → 可发射的 refs（还没被 L3 覆盖时使用） */
export function hintsToRefs(analysis: LocalAnalysis): AnalyzedLineRef[] {
  const refs: AnalyzedLineRef[] = [];
  for (const hint of analysis.hints.values()) {
    if (!hint.refType) {
      continue;
    }
    refs.push({
      name: hint.node.token.value,
      kind: hint.kind ?? 'unknown',
      refType: hint.refType,
      start: hint.node.start,
      end: hint.node.end,
      source: 'syntax',
      confidence: hint.confidence,
    });
  }
  return refs;
}

/** 给 L3 用的查询：规则 emit 时按节点 id 拿 hint */
export function hintFor(analysis: LocalAnalysis, node: Node | undefined): SymbolHint | undefined {
  return node && node.kind === 'token' ? analysis.hints.get(node.id) : undefined;
}

/** 便捷入口：节点树 + 规则 → hints */
export function analyzeLocally(
  nodes: Node[],
  rules: LocalRule[],
  options: LocalAnalyzeOptions = {},
): LocalAnalysis {
  return classifyLocally(nodes, rules, options);
}

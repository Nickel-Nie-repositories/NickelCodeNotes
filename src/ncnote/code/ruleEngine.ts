import type { TokenKind } from './types';
import type { AnalyzedLineRef } from './types';
import type { GroupNode, Node, NodeTree, TokenNode } from './nodes';
import { buildNodeTree, findNodeById } from './nodes';
import type { RefSink } from './refs';
import { createRefSink } from './refs';
import { normalizeRefs } from './utils';

export type Detail = 0 | 1 | 2;

export interface PatternBase {
  /** 捕获名；repeat 时绑成数组 */
  capture?: string;
  /** 重复这个元素（连续匹配） */
  repeat?: { min?: number; max?: number };
}

export interface TokenPattern extends PatternBase {
  kind?: 'token';
  tokenKind?: TokenKind | TokenKind[];
  value?: string | string[];
}

export interface GroupPattern extends PatternBase {
  kind: 'group';
  /** 开括号的精确值 */
  open?: string | string[];
  /** 组内完整匹配（可选） */
  children?: Pattern[];
}

export interface ReducedPattern extends PatternBase {
  kind: 'reduced';
  label?: string | string[];
}

export type Pattern = TokenPattern | GroupPattern | ReducedPattern;

export type Bindings = Record<string, Node | Node[]>;

export interface RuleMatch {
  ruleId: string;
  start: number;
  end: number;
}

export interface RecurseSpec {
  /** 低于这个 detail 不展开组内 */
  minDetail?: Detail;
  /** 最大递归层数 */
  maxDepth?: number;
  /** 组内用哪套规则；不写沿用当前规则集 */
  rules?: Rule[];
}

export interface Rule {
  id: string;
  match: Pattern[];
  onMatch?: (bindings: Bindings, ctx: RuleContext) => void;
  recurse?: RecurseSpec;
  /** 匹配后压成这个标签的 reduced 节点（占位符） */
  replace?: string;
  /** 数字越大越优先 */
  priority?: number;
}

export interface RuleContext {
  detail: Detail;
  depth: number;
  refs: AnalyzedLineRef[];
  sink: RefSink;
  matches: RuleMatch[];
  trace?: (message: string) => void;
  recurse: (children: Node[], rules: Rule[], depth: number) => void;
}

export interface RuleAnalysis {
  refs: AnalyzedLineRef[];
  incomplete: boolean;
  tree: NodeTree;
  matches: RuleMatch[];
}

function tokenValueMatches(
  value: Node | { kind: TokenKind; value: string } | undefined,
  expected: string | string[] | undefined,
): boolean {
  if (!expected) {
    return true;
  }
  if (!value) {
    return false;
  }
  const raw =
    'token' in value
      ? (value as Node & { kind: 'token' }).token
      : (value as { kind: TokenKind; value: string });
  const values = Array.isArray(expected) ? expected : [expected];
  return values.includes(raw.value);
}

function tokenKindMatches(node: Node, expected: TokenKind | TokenKind[] | undefined): boolean {
  if (!expected) {
    return true;
  }
  if (node.kind !== 'token') {
    return false;
  }
  const kinds = Array.isArray(expected) ? expected : [expected];
  return kinds.includes(node.token.kind);
}

/** 单个 pattern 在 index 处匹配一个节点 */
function matchOne(node: Node | undefined, pattern: Pattern): Node | null {
  if (!node) {
    return null;
  }
  if (pattern.kind === 'group') {
    if (node.kind !== 'group') {
      return null;
    }
    if (!tokenValueMatches(node.open, pattern.open)) {
      return null;
    }
    if (pattern.children) {
      const inner = matchSequence(node.children, 0, pattern.children);
      if (!inner || inner.end !== node.children.length) {
        return null;
      }
    }
    return node;
  }

  if (pattern.kind === 'reduced') {
    if (node.kind !== 'reduced') {
      return null;
    }
    if (pattern.label) {
      const labels = Array.isArray(pattern.label) ? pattern.label : [pattern.label];
      if (!labels.includes(node.label)) {
        return null;
      }
    }
    return node;
  }

  if (node.kind !== 'token') {
    return null;
  }
  if (!tokenKindMatches(node, pattern.tokenKind)) {
    return null;
  }
  if (!tokenValueMatches(node, pattern.value)) {
    return null;
  }
  return node;
}

/**
 * 序列匹配：返回捕获和结束下标（不含）。
 * 支持 capture、repeat、组模式（可要求组内完整匹配）。
 */
export function matchSequence(
  nodes: Node[],
  start: number,
  patterns: Pattern[],
): { bindings: Bindings; end: number } | null {
  let index = start;
  const bindings: Bindings = {};

  for (const pattern of patterns) {
    if (pattern.repeat) {
      const min = pattern.repeat.min ?? 0;
      const max = pattern.repeat.max ?? Number.POSITIVE_INFINITY;
      const captured: Node[] = [];
      while (captured.length < max) {
        const matched = matchOne(nodes[index], pattern);
        if (!matched) {
          break;
        }
        captured.push(matched);
        index += 1;
      }
      if (captured.length < min) {
        return null;
      }
      if (pattern.capture) {
        bindings[pattern.capture] = captured;
      }
      continue;
    }

    const matched = matchOne(nodes[index], pattern);
    if (!matched) {
      return null;
    }
    if (pattern.capture) {
      bindings[pattern.capture] = matched;
    }
    index += 1;
  }

  return { bindings, end: index };
}

function selectRule(nodes: Node[], index: number, rules: Rule[]): { rule: Rule; match: { bindings: Bindings; end: number } } | null {
  let best: { rule: Rule; match: { bindings: Bindings; end: number } } | null = null;
  for (const rule of rules) {
    const match = matchSequence(nodes, index, rule.match);
    if (!match) {
      continue;
    }
    if (!best) {
      best = { rule, match };
      continue;
    }
    const bestPriority = best.rule.priority ?? 0;
    const priority = rule.priority ?? 0;
    if (priority > bestPriority || (priority === bestPriority && match.end > best.match.end)) {
      best = { rule, match };
    }
  }
  return best;
}

function runRules(nodes: Node[], rules: Rule[], ctx: RuleContext): void {
  let index = 0;
  let guard = 0;
  const limit = Math.max(64, nodes.length * 32);

  while (index < nodes.length) {
    guard += 1;
    if (guard > limit) {
      ctx.trace?.('rule engine: guard limit hit');
      return;
    }

    const selected = selectRule(nodes, index, rules);
    if (!selected) {
      index += 1;
      continue;
    }

    const { rule, match } = selected;
    const before = ctx.refs.length;
    ctx.trace?.(`match ${rule.id} @ ${index}..${match.end}`);

    rule.onMatch?.(match.bindings, ctx);

    ctx.matches.push({
      ruleId: rule.id,
      start: nodes[index]?.start ?? 0,
      end: nodes[match.end - 1]?.end ?? 0,
    });

    // 组内递归（按 detail 决定）
    if (rule.recurse) {
      const minDetail = rule.recurse.minDetail ?? 1;
      const maxDepth = rule.recurse.maxDepth ?? 3;
      if (ctx.detail >= minDetail && ctx.depth < maxDepth) {
        const groups: GroupNode[] = [];
        for (const value of Object.values(match.bindings)) {
          if (Array.isArray(value)) {
            groups.push(...value.filter((node): node is GroupNode => node.kind === 'group'));
          } else if (value.kind === 'group') {
            groups.push(value);
          }
        }
        for (const group of groups) {
          ctx.recurse(group.children, rule.recurse.rules ?? rules, ctx.depth + 1);
        }
      }
    }

    if (rule.replace) {
      const reduced = {
        id: `r-${rule.id}-${index}`,
        kind: 'reduced' as const,
        label: rule.replace,
        start: nodes[index]?.start ?? 0,
        end: nodes[match.end - 1]?.end ?? 0,
        refs: ctx.refs.slice(before),
      };
      nodes.splice(index, match.end - index, reduced);
      index += 1;
      continue;
    }

    index = match.end;
  }
}

export interface AnalyzeNodesOptions {
  detail?: Detail;
  trace?: (message: string) => void;
}

/** L3 入口：token → 平衡组树 → 规则匹配（sink 收集 refs） */
export function analyzeNodes(
  tokens: Parameters<typeof buildNodeTree>[0],
  rules: Rule[],
  options: AnalyzeNodesOptions = {},
): RuleAnalysis {
  const tree = buildNodeTree(tokens);
  const refs: AnalyzedLineRef[] = [];
  const matches: RuleMatch[] = [];
  const sink = createRefSink(refs);

  const ctx: RuleContext = {
    detail: options.detail ?? 0,
    depth: 0,
    refs,
    sink,
    matches,
    trace: options.trace,
    recurse: (children, childRules, depth) => {
      const childCtx: RuleContext = { ...ctx, depth };
      runRules(children, childRules, childCtx);
    },
  };

  runRules(tree.children, rules, ctx);

  return {
    refs: normalizeRefs(refs),
    incomplete: tree.incomplete,
    tree,
    matches,
  };
}

export interface ExpandOptions {
  detail?: Detail;
  rules?: Rule[];
}

/**
 * 延迟展开：对某个组节点补跑规则（例如单行时不展开 typedef struct 的成员，
 * 之后需要精确信息时再展开这棵树里对应的组）。
 */
export function expandAnalysis(
  analysis: RuleAnalysis,
  nodeId: string,
  rules: Rule[],
  options: ExpandOptions = {},
): AnalyzedLineRef[] {
  const node = findNodeById(analysis.tree.children, nodeId);
  if (!node || node.kind !== 'group') {
    return [];
  }

  const refs: AnalyzedLineRef[] = [];
  const sink = createRefSink(refs);
  const ctx: RuleContext = {
    detail: options.detail ?? 2,
    depth: 0,
    refs,
    sink,
    matches: [],
    trace: undefined,
    recurse: (children, childRules, depth) => {
      const childCtx: RuleContext = { ...ctx, depth };
      runRules(children, childRules, childCtx);
    },
  };
  runRules(node.children, options.rules ?? rules, ctx);
  return normalizeRefs(refs);
}

export type { GroupNode, TokenNode, Node };

import { buildNodeTree } from './nodes';
import type { GrammarAstNode, GrammarCaptureBase, GrammarChoicePattern, GrammarContext, GrammarDefinition, GrammarExpressionParser, GrammarGroupPattern, GrammarParseOptions, GrammarParseResult, GrammarPattern, GrammarReferencePattern, GrammarRepeatPattern, GrammarSequencePattern, GrammarTokenPattern, GrammarReducedPattern } from './grammarTypes';

/**
 * 语法规则由 Pattern 组合子描述；这里把规则编译成
 * (nodes, index, ctx) -> { node, next } 的解析函数。
 * index 是唯一的游标参数，不做独立的 Cursor 对象。
 *
 * 语法层只产出 AST；语义 refs 由语言入口/AST visitor 负责。
 */
export function compileGrammar(definition: GrammarDefinition): {
  parse: (
    ruleName: string,
    nodes: import('./nodes').Node[],
    options?: GrammarParseOptions,
    index?: number,
  ) => GrammarParseResult<GrammarAstNode> | null;
} {
  const patterns = definition.rules;
  const parsers = new Map<string, (nodes: import('./nodes').Node[], index: number, ctx: GrammarContext) => GrammarParseResult<GrammarAstNode> | null>();

  for (const name of Object.keys(patterns)) {
    parsers.set(name, (nodes, index, ctx) => {
      const pattern = patterns[name];
      if (!pattern) {
        return null;
      }
      const key = `${name}@${index}`;
      if (ctx.active.has(key)) {
        return null;
      }
      ctx.active.add(key);
      let result: PatternResult | null = null;
      try {
        result = parsePattern(pattern, nodes, index, ctx, parsers);
      } finally {
        ctx.active.delete(key);
      }
      if (!result) {
        return null;
      }
      const start = nodes[index]?.start ?? 0;
      const end = result.next > index
        ? (nodes[result.next - 1]?.end ?? start)
        : start;
      return {
        value: {
          id: ctx.nextId(),
          kind: 'rule',
          rule: name,
          start,
          end,
          children: result.values,
          bindings: result.bindings,
        },
        next: result.next,
      };
    });
  }

  return {
    parse(ruleName, nodes, options = {}, index = 0) {
      const parser = parsers.get(ruleName);
      if (!parser) {
        return null;
      }
      const ctx = createGrammarContext(options);
      return parser(nodes, index, ctx);
    },
  };
}

/** 便捷入口：编译一次并解析一条语句/一个节点数组 */
export function parseGrammar(
  definition: GrammarDefinition,
  ruleName: string,
  nodes: import('./nodes').Node[],
  options: GrammarParseOptions = {},
  index = 0,
): GrammarParseResult<GrammarAstNode> | null {
  return compileGrammar(definition).parse(ruleName, nodes, options, index);
}

export function createGrammarContext(options: GrammarParseOptions = {}): GrammarContext {
  let counter = 0;
  return {
    detail: options.detail ?? 0,
    parseExpression: options.parseExpression,
    trace: options.trace,
    active: new Set(),
    nextId: () => `grammar-${++counter}`,
  };
}

interface PatternResult {
  values: GrammarAstNode[];
  bindings: Record<string, GrammarAstNode | GrammarAstNode[]>;
  next: number;
}

function mergeBindings(
  target: Record<string, GrammarAstNode | GrammarAstNode[]>,
  source: Record<string, GrammarAstNode | GrammarAstNode[]>,
): void {
  for (const [key, value] of Object.entries(source)) {
    target[key] = value;
  }
}

function applyCapture(pattern: GrammarCaptureBase, result: PatternResult): PatternResult {
  if (!pattern.capture) {
    return result;
  }
  result.bindings[pattern.capture] =
    result.values.length === 1 ? result.values[0] : result.values;
  return result;
}

function nodeToAst(node: import('./nodes').Node): GrammarAstNode {
  if (node.kind === 'token') {
    return {
      id: node.id,
      kind: 'token',
      start: node.start,
      end: node.end,
      tokenKind: node.token.kind,
      value: node.token.value,
      children: [],
    };
  }
  if (node.kind === 'group') {
    return {
      id: node.id,
      kind: 'group',
      start: node.start,
      end: node.end,
      value: node.open.value,
      children: node.children.map(nodeToAst),
    };
  }
  return {
    id: node.id,
    kind: 'reduced',
    start: node.start,
    end: node.end,
    value: node.label,
    children: [],
  };
}

function tokenMatches(node: import('./nodes').Node, pattern: GrammarTokenPattern): boolean {
  if (node.kind !== 'token') {
    return false;
  }
  if (pattern.tokenKind) {
    const kinds = Array.isArray(pattern.tokenKind) ? pattern.tokenKind : [pattern.tokenKind];
    if (!kinds.includes(node.token.kind)) {
      return false;
    }
  }
  if (pattern.value) {
    const values = Array.isArray(pattern.value) ? pattern.value : [pattern.value];
    if (!values.includes(node.token.value)) {
      return false;
    }
  }
  return true;
}

function opaqueExpression(
  nodes: import('./nodes').Node[],
  index: number,
  pattern: GrammarPattern,
): PatternResult | null {
  if (index >= nodes.length) {
    return null;
  }
  const stop = new Set(
    pattern.kind === 'expression' && pattern.stop
      ? pattern.stop
      : [';', ',', ')', ']', '}'],
  );
  const first = nodes[index];
  if (first.kind === 'token' && stop.has(first.token.value)) {
    return null;
  }
  let end = index;
  while (end < nodes.length) {
    const node = nodes[end];
    if (end > index && node.kind === 'token' && stop.has(node.token.value)) {
      break;
    }
    end += 1;
  }
  if (end === index) {
    return null;
  }
  const start = nodes[index].start;
  const last = nodes[end - 1];
  return {
    values: [
      {
        id: `expression-${start}-${last.end}`,
        kind: 'expression',
        start,
        end: last.end,
        opaque: true,
        children: nodes.slice(index, end).map(nodeToAst),
      },
    ],
    bindings: {},
    next: end,
  };
}

function parsePattern(
  pattern: GrammarPattern,
  nodes: import('./nodes').Node[],
  index: number,
  ctx: GrammarContext,
  parsers: Map<string, (nodes: import('./nodes').Node[], index: number, ctx: GrammarContext) => GrammarParseResult<GrammarAstNode> | null>,
): PatternResult | null {
  switch (pattern.kind) {
    case 'token': {
      const node = nodes[index];
      if (!node || !tokenMatches(node, pattern)) {
        return null;
      }
      return applyCapture(pattern, { values: [nodeToAst(node)], bindings: {}, next: index + 1 });
    }
    case 'group': {
      const node = nodes[index];
      if (!node || node.kind !== 'group') {
        return null;
      }
      const open = pattern.open
        ? Array.isArray(pattern.open) ? pattern.open : [pattern.open]
        : null;
      if (open && !open.includes(node.open.value)) {
        return null;
      }
      let children: GrammarAstNode[] = node.children.map(nodeToAst);
      let next = index + 1;
      if (pattern.children) {
        const inner = parsePattern(pattern.children, node.children, 0, ctx, parsers);
        if (!inner || inner.next !== node.children.length) {
          return null;
        }
        children = inner.values;
      }
      return applyCapture(pattern, {
        values: [{
          id: node.id,
          kind: 'group',
          start: node.start,
          end: node.end,
          value: node.open.value,
          children,
        }],
        bindings: {},
        next,
      });
    }
    case 'reduced': {
      const node = nodes[index];
      if (!node || node.kind !== 'reduced') {
        return null;
      }
      if (pattern.label) {
        const labels = Array.isArray(pattern.label) ? pattern.label : [pattern.label];
        if (!labels.includes(node.label)) {
          return null;
        }
      }
      return applyCapture(pattern, { values: [nodeToAst(node)], bindings: {}, next: index + 1 });
    }
    case 'choice': {
      for (const alternative of pattern.alternatives) {
        const result = parsePattern(alternative, nodes, index, ctx, parsers);
        if (result) {
          return applyCapture(pattern, result);
        }
      }
      return null;
    }
    case 'reference': {
      const parser = parsers.get(pattern.rule);
      if (!parser) {
        return null;
      }
      const result = parser(nodes, index, ctx);
      if (!result) {
        return null;
      }
      return applyCapture(pattern, {
        values: [result.value],
        bindings: {},
        next: result.next,
      });
    }
    case 'sequence': {
      let cursor = index;
      const values: GrammarAstNode[] = [];
      const bindings: Record<string, GrammarAstNode | GrammarAstNode[]> = {};
      for (const part of pattern.parts) {
        const result = parsePattern(part, nodes, cursor, ctx, parsers);
        if (!result) {
          return null;
        }
        values.push(...result.values);
        mergeBindings(bindings, result.bindings);
        cursor = result.next;
      }
      return applyCapture(pattern, { values, bindings, next: cursor });
    }
    case 'repeat': {
      let cursor = index;
      const values: GrammarAstNode[] = [];
      const bindings: Record<string, GrammarAstNode | GrammarAstNode[]> = {};
      const min = pattern.min ?? 0;
      const max = pattern.max ?? Number.POSITIVE_INFINITY;
      let count = 0;
      while (count < max) {
        const result = parsePattern(pattern.pattern, nodes, cursor, ctx, parsers);
        if (!result || result.next === cursor) {
          break;
        }
        values.push(...result.values);
        mergeBindings(bindings, result.bindings);
        cursor = result.next;
        count += 1;
      }
      if (count < min) {
        return null;
      }
      const out = applyCapture(pattern, { values, bindings, next: cursor });
      if (pattern.capture) {
        out.bindings[pattern.capture] = values;
      }
      return out;
    }
    case 'expression': {
      const minDetail = pattern.minDetail ?? 1;
      const parseExpression = ctx.parseExpression;
      const shouldOpaque =
        pattern.mode === 'opaque' ||
        ctx.detail < minDetail ||
        !parseExpression;
      if (shouldOpaque || !parseExpression) {
        return opaqueExpression(nodes, index, pattern);
      }
      const parsed = parseExpression(nodes, index, ctx);
      if (!parsed) {
        return null;
      }
      return applyCapture(pattern, {
        values: [parsed.value],
        bindings: {},
        next: parsed.next,
      });
    }
    default:
      return null;
  }
}

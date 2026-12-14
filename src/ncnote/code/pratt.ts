import type { GrammarDetail } from './grammarTypes';
import type { AstNode, ParseResult } from './syntax/ast';
import type { Node, TokenNode } from './nodes';

/** Pratt 与文法共用同一个 AST 节点类型 */
export type PrattNode = AstNode;
export type PrattResult = ParseResult<AstNode>;

export interface PrefixOperator {
  tokens: string[];
  precedence: number;
  /** 自定义前缀解析；省略则用 build 包住右边表达式 */
  parse?: (
    operator: TokenNode,
    nodes: Node[],
    rhsIndex: number,
    ctx: PrattContext,
  ) => PrattResult | null;
  build?: (operator: TokenNode, operand: PrattNode, ctx: PrattContext) => PrattNode;
}

export interface InfixOperator {
  tokens: string[];
  precedence: number;
  associativity?: 'left' | 'right';
  /** 右边解析成表达式还是类型（as/satisfies） */
  right?: 'expression' | 'type';
  parse?: (
    left: PrattNode,
    operator: Node,
    nodes: Node[],
    rhsIndex: number,
    ctx: PrattContext,
  ) => PrattResult | null;
  build?: (
    left: PrattNode,
    operator: Node,
    right: PrattNode,
    ctx: PrattContext,
  ) => PrattNode;
}

export interface PostfixOperator {
  tokens: string[];
  precedence: number;
  parse?: (
    left: PrattNode,
    operator: Node,
    nodes: Node[],
    afterIndex: number,
    ctx: PrattContext,
  ) => PrattResult | null;
  build?: (
    left: PrattNode,
    operator: Node,
    ctx: PrattContext,
  ) => PrattNode;
}

export interface PrattTable {
  prefixes: PrefixOperator[];
  infixes: InfixOperator[];
  postfixes: PostfixOperator[];
}

export type PrattAtomParser = (
  nodes: Node[],
  index: number,
  ctx: PrattContext,
) => PrattResult | null;

export type PrattTypeParser = (
  nodes: Node[],
  index: number,
  ctx: PrattContext,
) => PrattResult | null;

/**
 * 在普通 postfix / infix 之前尝试的泛型/特殊后缀。
 * 返回 null 表示不匹配，继续按普通操作符处理（例如回退到 < 比较）。
 */
export type PrattPostfixHook = (
  left: PrattNode,
  nodes: Node[],
  index: number,
  ctx: PrattContext,
) => PrattResult | null;

export interface PrattContext {
  detail: GrammarDetail;
  table: PrattTable;
  parseExpression: (
    nodes: Node[],
    index: number,
    minBp: number,
    ctx: PrattContext,
  ) => PrattResult | null;
  parseType?: PrattTypeParser;
  nextId: () => string;
  trace?: (message: string) => void;
}

export interface PrattParserOptions {
  table: PrattTable;
  parseAtom: PrattAtomParser;
  parseType?: PrattTypeParser;
  tryParsePostfix?: PrattPostfixHook;
  detail?: GrammarDetail;
  trace?: (message: string) => void;
}

export interface PrattParseOptions {
  detail?: GrammarDetail;
  parseType?: PrattTypeParser;
  tryParsePostfix?: PrattPostfixHook;
  trace?: (message: string) => void;
}

export interface PrattParser {
  parse(
    nodes: Node[],
    index: number,
    options?: PrattParseOptions,
  ): PrattResult | null;
}

function tokenOf(node: Node | undefined): TokenNode | null {
  return node && node.kind === 'token' ? node : null;
}

function operatorValue(node: Node | undefined): string | null {
  if (!node) {
    return null;
  }
  if (node.kind === 'token') {
    return node.token.value;
  }
  if (node.kind === 'group') {
    return node.open.value;
  }
  return null;
}

function tokenValue(node: Node | undefined): string | null {
  const token = tokenOf(node);
  return token ? token.token.value : null;
}

function findPrefix(table: PrattTable, node: Node | undefined): PrefixOperator | undefined {
  const value = tokenValue(node);
  if (value === null) {
    return undefined;
  }
  return table.prefixes.find((operator) => operator.tokens.includes(value));
}

function findInfix(table: PrattTable, node: Node | undefined): InfixOperator | undefined {
  const value = tokenValue(node);
  if (value === null) {
    return undefined;
  }
  return table.infixes.find((operator) => operator.tokens.includes(value));
}

function findPostfix(table: PrattTable, node: Node | undefined): PostfixOperator | undefined {
  const value = operatorValue(node);
  if (value === null) {
    return undefined;
  }
  return table.postfixes.find((operator) => operator.tokens.includes(value));
}

function makeNode(
  ctx: PrattContext,
  kind: string,
  start: number,
  end: number,
  children: PrattNode[],
  value?: string,
  operator?: string,
): PrattNode {
  return {
    id: ctx.nextId(),
    kind,
    start,
    end,
    value,
    operator,
    children,
  };
}

/**
 * 通用 Pratt 内核。
 *
 * cursor 不是一个对象：nodes + index 由调用方透传，递归解析通过
 * ctx.parseExpression(nodes, index, minBp, ctx) 完成。
 * 操作符表由语言层提供；atom 解析也由语言层提供。
 */
export function createPrattParser(options: PrattParserOptions): PrattParser {
  const parse = (
    nodes: Node[],
    index: number,
    parseOptions: PrattParseOptions = {},
  ): PrattResult | null => {
    let counter = 0;
    const tryParsePostfix =
      parseOptions.tryParsePostfix ?? options.tryParsePostfix;
    const ctx: PrattContext = {
      detail: parseOptions.detail ?? options.detail ?? 0,
      table: options.table,
      parseExpression: (innerNodes, innerIndex, minBp, innerCtx) =>
        parseInternal(innerNodes, innerIndex, minBp, innerCtx, tryParsePostfix),
      ...(parseOptions.parseType ?? options.parseType
        ? { parseType: parseOptions.parseType ?? options.parseType }
        : {}),
      nextId: () => `pratt-${++counter}`,
      trace: parseOptions.trace ?? options.trace,
    };
    return parseInternal(nodes, index, 0, ctx, tryParsePostfix);
  };

  const parseInternal = (
    nodes: Node[],
    index: number,
    minBp: number,
    ctx: PrattContext,
    tryParsePostfix?: PrattPostfixHook,
  ): PrattResult | null => {
    if (index >= nodes.length) {
      return null;
    }

    let left: PrattNode;
    const current = nodes[index];
    const prefix = findPrefix(ctx.table, current);
    if (prefix) {
      const operator = tokenOf(current);
      if (!operator) {
        return null;
      }
      if (prefix.parse) {
        const parsed = prefix.parse(operator, nodes, index + 1, ctx);
        if (!parsed) {
          return null;
        }
        left = parsed.value;
        index = parsed.next;
      } else {
        const rhs = parseInternal(nodes, index + 1, prefix.precedence, ctx, tryParsePostfix);
        if (!rhs) {
          return null;
        }
        left = prefix.build
          ? prefix.build(operator, rhs.value, ctx)
          : makeNode(
              ctx,
              'unary',
              operator.start,
              rhs.value.end,
              [rhs.value],
              operator.token.value,
              operator.token.value,
            );
        index = rhs.next;
      }
    } else {
      const atom = options.parseAtom(nodes, index, ctx);
      if (!atom) {
        return null;
      }
      left = atom.value;
      index = atom.next;
    }

    while (index < nodes.length) {
      const node = nodes[index];
      const hooked = tryParsePostfix?.(left, nodes, index, ctx);
      if (hooked && hooked.next > index) {
        left = hooked.value;
        index = hooked.next;
        continue;
      }
      const postfix = findPostfix(ctx.table, node);
      if (postfix && postfix.precedence > minBp) {
        if (postfix.parse) {
          const parsed = postfix.parse(left, node, nodes, index + 1, ctx);
          if (!parsed) {
            return null;
          }
          left = parsed.value;
          index = parsed.next;
        } else {
          left = postfix.build
            ? postfix.build(left, node, ctx)
            : makeNode(
                ctx,
                'postfix',
                left.start,
                node.end,
                [left],
                operatorValue(node) ?? undefined,
                operatorValue(node) ?? undefined,
              );
          index += 1;
        }
        continue;
      }

      const infix = findInfix(ctx.table, node);
      if (!infix || infix.precedence <= minBp) {
        break;
      }

      if (infix.parse) {
        const parsed = infix.parse(left, node, nodes, index + 1, ctx);
        if (!parsed) {
          return null;
        }
        left = parsed.value;
        index = parsed.next;
        continue;
      }

      const rightKind = infix.right ?? 'expression';
      let right: PrattResult | null;
      if (rightKind === 'type') {
        right = ctx.parseType
          ? ctx.parseType(nodes, index + 1, ctx)
          : null;
      } else {
        const rhsBp =
          infix.associativity === 'right'
            ? infix.precedence - 1
            : infix.precedence;
        right = parseInternal(nodes, index + 1, rhsBp, ctx, tryParsePostfix);
      }
      if (!right) {
        return null;
      }
      left = infix.build
        ? infix.build(left, node, right.value, ctx)
        : makeNode(
            ctx,
            'binary',
            left.start,
            right.value.end,
            [left, right.value],
            operatorValue(node) ?? infix.tokens[0],
            operatorValue(node) ?? infix.tokens[0],
          );
      index = right.next;
    }

    return { value: left, next: index };
  };

  return { parse };
}

export { operatorValue };

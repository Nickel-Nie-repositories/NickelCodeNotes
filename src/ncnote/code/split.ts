import type { GroupNode, Node } from './nodes';
import type { Token, TokenKind } from './types';

/**
 * 列表/表达式拆分工具。
 *
 * 只做“一层”拆分，不递归：
 * - splitArgs：按顶层分隔符（默认逗号）拆参数/成员/声明；
 * - splitOperandFromExpr：按顶层运算符拆操作数片段；
 *   平衡组作为一个整体保留在片段里，片段本身可能还是更深的表达式，
 *   由语言在需要时再次调用（递归深度由语言控制）。
 */

export interface SplitTopLevelOptions {
  /** 丢弃空片段（默认 true） */
  dropEmpty?: boolean;
  /** 只把这些 token 种类的值当分隔符（默认所有 token） */
  separatorKinds?: TokenKind[];
}

function asValues(value: string | string[]): string[] {
  return Array.isArray(value) ? value : [value];
}

/** 通用：按顶层 token 的值拆分；组节点永远不拆 */
export function splitTopLevel(
  nodes: Node[],
  separators: string | string[],
  options: SplitTopLevelOptions = {},
): Node[][] {
  const values = new Set(asValues(separators));
  const kinds = options.separatorKinds ? new Set(options.separatorKinds) : undefined;
  const dropEmpty = options.dropEmpty !== false;

  const slices: Node[][] = [];
  let current: Node[] = [];

  const flush = (): void => {
    if (current.length > 0 || !dropEmpty) {
      slices.push(current);
    }
    current = [];
  };

  for (const node of nodes) {
    if (node.kind === 'group') {
      current.push(node);
      continue;
    }
    if (node.kind === 'reduced') {
      current.push(node);
      continue;
    }
    const token = node.token;
    const isSeparator =
      values.has(token.value) && (!kinds || kinds.has(token.kind));
    if (isSeparator) {
      flush();
      continue;
    }
    current.push(node);
  }
  flush();

  return slices;
}

/**
 * 拆参数表：传入括号组或组内节点，按顶层分隔符（默认逗号）拆。
 * 平衡组保留为整体，嵌套逗号不会被拆开。
 */
export function splitArgs(
  input: GroupNode | Node[],
  separators: string | string[] = ',',
  options: SplitTopLevelOptions = {},
): Node[][] {
  const nodes = Array.isArray(input) ? input : input.children;
  return splitTopLevel(nodes, separators, options);
}

/** 常见表达式运算符（语言可覆盖） */
export const DEFAULT_EXPRESSION_OPERATORS: string[] = [
  '+',
  '-',
  '*',
  '/',
  '%',
  '**',
  '==',
  '===',
  '!=',
  '!==',
  '<',
  '>',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '&',
  '|',
  '^',
  '<<',
  '>>',
  '>>>',
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '<<=',
  '>>=',
  '>>>=',
  '&&=',
  '||=',
  '??=',
];

export interface SplitOperandOptions {
  /** 顶层运算符值；不传用 DEFAULT_EXPRESSION_OPERATORS */
  operators?: string[];
  /** 运算符所在 token 种类，默认 ['operator'] */
  operatorKinds?: TokenKind[];
  /** 丢弃空片段（默认 true）；一元运算符会产生空片段 */
  dropEmpty?: boolean;
}

/**
 * 按顶层运算符拆操作数片段。
 *
 * 不做优先级、不递归、不判断一元/二元：
 *   a + b * c        → [a] [b] [c]
 *   -x + sqrt(a) + n → [x] [sqrt, group(a)] [n]
 *   (a + b) * c      → [group(a + b)] [c]
 *
 * 组（括号）整体保留；`(a + b)` 这种片段需要更深分析时，
 * 语言再对 group.children 调一次即可。
 */
export function splitOperandFromExpr(
  input: GroupNode | Node[],
  options: SplitOperandOptions = {},
): Node[][] {
  const nodes = Array.isArray(input) ? input : input.children;
  const operators = options.operators ?? DEFAULT_EXPRESSION_OPERATORS;
  return splitTopLevel(nodes, operators, {
    dropEmpty: options.dropEmpty,
    separatorKinds: options.operatorKinds ?? ['operator'],
  });
}

/** 便利：判断一个 token 是否在给定值里（给语言做额外过滤用） */
export function tokenIs(token: Token | undefined, values: string | string[]): boolean {
  if (!token) {
    return false;
  }
  return asValues(values).includes(token.value);
}

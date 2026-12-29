import type { Node } from './nodes';
import type { AstNode, ParseResult } from './syntax/ast';

export type GrammarDetail = 0 | 1 | 2;

export type ParseRuleEntry<TNode = AstNode> = (
  rule: string,
  nodes: Node[],
  index: number,
  context: ParseContext<TNode>,
) => ParseResult<TNode> | null;

export type ParseExpressionEntry<TNode = AstNode> = (
  nodes: Node[],
  index: number,
  minBp: number,
  context: ParseContext<TNode>,
) => ParseResult<TNode> | null;

export type ParseTypeEntry<TNode = AstNode> = (
  nodes: Node[],
  index: number,
  context: ParseContext<TNode>,
) => ParseResult<TNode> | null;

/**
 * 语法前端共享的解析上下文。
 *
 * 上下文只保存一次 parse 内共享的状态和服务；nodes 与 index 作为参数透传，
 * 不放进上下文。这样读取 group.children 等子节点数组时不需要重建上下文，
 * 也能保持“index 是唯一游标”的约定。
 *
 * 具体 entry 由调用方安装；当前旧 AstNode 引擎和新 SourceIR 引擎可以使用不同的 TNode。
 */
export interface ParseContext<TNode = AstNode> {
  detail: GrammarDetail;
  trace?: (message: string) => void;
  /** 正在解析的 rule/expression/type 标识，调用方应按 domain 加前缀 */
  active: Set<string>;
  /** 同一 parse 内的缓存；key 也应按 domain 区分 */
  memo: Map<string, ParseResult<TNode> | null>;
  nextId: () => string;

  /** 调用已编译的 GrammarPattern 规则 */
  parseRule?: ParseRuleEntry<TNode>;
  /** 表达式入口；minBp 供 Pratt 递归使用 */
  parseExpression?: ParseExpressionEntry<TNode>;
  /** 类型表达式入口；以后可以换成独立类型 Pratt 的包装 */
  parseType?: ParseTypeEntry<TNode>;
}

export interface ParseContextOptions<TNode = AstNode> {
  detail?: GrammarDetail;
  trace?: (message: string) => void;
  parseRule?: ParseRuleEntry<TNode>;
  parseExpression?: ParseExpressionEntry<TNode>;
  parseType?: ParseTypeEntry<TNode>;
}

export function createParseContext<TNode = AstNode>(
  options: ParseContextOptions<TNode> = {},
): ParseContext<TNode> {
  let counter = 0;
  return {
    detail: options.detail ?? 0,
    trace: options.trace,
    active: new Set(),
    memo: new Map(),
    nextId: () => `parse-${++counter}`,
    parseRule: options.parseRule,
    parseExpression: options.parseExpression,
    parseType: options.parseType,
  };
}

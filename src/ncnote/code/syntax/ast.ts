import type { TokenKind } from '../types';

export interface Span {
  /** 解析源文本内的 0-based UTF-16 偏移 */
  start: number;
  end: number;
}

export interface ParseResult<T> {
  value: T;
  next: number;
}

/**
 * 过渡期的旧语法 AST。
 *
 * 新语法层的输出是 `ir/source.ts` 中的 SourceIR；这里仍被现有文法/Pratt 使用，
 * 等新语法链路接通后再删除，不在本轮迁移中提前移除。
 *
 * 不绑定具体解析引擎：自研文法/Pratt、tree-sitter 适配器都应产出这个形状。
 * - children 按源码顺序放全部子节点；
 * - fields 是产生该节点的规则命名的槽位（如 name / callee / body）；
 * - opaque 表示未展开的原始区域，仍可保留 token 子节点；
 * - error 表示错误恢复产生的节点；
 * - start/end 相对本次 parse 的 source 文本。
 */
export interface AstNode extends Span {
  id: string;
  kind: string;
  children: AstNode[];
  /** 标识符名、字面量文本等 */
  value?: string;
  /** 表达式节点的操作符原文 */
  operator?: string;
  tokenKind?: TokenKind;
  /** 产出该节点的文法规则名（直接来自文法的节点才有） */
  rule?: string;
  /** 区域未结构化展开，children 通常包含原始 token */
  opaque?: boolean;
  /** 解析错误或错误恢复产生的节点 */
  error?: boolean;
  /** 规则捕获的命名槽位 */
  fields?: Record<string, AstNode | AstNode[]>;
  meta?: Record<string, unknown>;
}

/** 按本次 parse 的输入源计算的诊断，不做行列换算 */
export interface ParseDiagnostic extends Span {
  severity: 'error' | 'incomplete';
  message: string;
  expected?: string[];
}

/**
 * 语法引擎的统一结果。
 * 任何 parse 都不应该因为语法错误抛异常；失败写入 diagnostics，并尽量保留 root。
 */
export interface SyntaxResult {
  root: AstNode;
  diagnostics: ParseDiagnostic[];
  /** 输入是否在尚未闭合的结构中结束 */
  incomplete: boolean;
}

/** 取一个命名槽位；数组槽位返回 undefined，避免把多个节点当成单个 */
export function astField(node: AstNode, name: string): AstNode | undefined {
  const value = node.fields?.[name];
  return value && !Array.isArray(value) ? value : undefined;
}

/** 先序遍历 AST（不重复访问 fields，fields 中的节点同时也在 children 里） */
export function walkAst(
  node: AstNode,
  visit: (node: AstNode, parent: AstNode | undefined) => void,
  parent?: AstNode,
): void {
  visit(node, parent);
  for (const child of node.children) {
    walkAst(child, visit, node);
  }
}

/** 子树是否包含错误节点 */
export function astHasErrors(node: AstNode): boolean {
  if (node.error) {
    return true;
  }
  return node.children.some(astHasErrors);
}

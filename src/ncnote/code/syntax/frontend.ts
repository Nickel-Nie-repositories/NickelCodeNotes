import type { SyntaxResult } from './ast';

export interface SyntaxParseOptions {
  trace?: (message: string) => void;
}

/**
 * 语法前端的引擎无关端口。
 *
 * 语言模块只通过它向分析层交付 AST：
 * - 当前可以背后是自研的文法组合子 + Pratt；
 * - 以后也可以换成 tree-sitter 等实现；
 * - 分析层、角色映射、文档索引和便签功能都只依赖 SyntaxResult，不依赖引擎内部。
 *
 * source 是本次解析的完整输入（一行、一条逻辑语句或一个单元），
 * AST 的 span 都相对这个 source。更外层的文档坐标由调用方映射。
 */
export interface SyntaxFrontend {
  parse(source: string, options?: SyntaxParseOptions): SyntaxResult;
}

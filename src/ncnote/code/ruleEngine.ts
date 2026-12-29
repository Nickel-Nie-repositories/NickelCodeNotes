/**
 * 语法引擎入口。
 *
 * 规则是静态的 GrammarPattern，编译后得到
 * (nodes, index, ctx) -> { node, next } 的递归下降解析函数。
 * index 直接透传，没有独立的 Cursor 对象。
 *
 * 表达式由 ExpressionPattern 交给语言自己的 Pratt 解析器；
 * 语法层只负责产出 AST，不直接写 refs。
 */
export * from './grammarTypes';
export { compileGrammar, parseGrammar, createGrammarContext } from './grammarParser';
export { createParseContext } from './parseContext';
export type {
  ParseContext,
  ParseContextOptions,
  ParseExpressionEntry,
  ParseRuleEntry,
  ParseTypeEntry,
} from './parseContext';

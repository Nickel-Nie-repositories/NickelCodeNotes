import type { RefKind, SymbolKind } from './kinds';

/** 词法 token 的种类（注释/字符串保留下来，但不参与符号识别） */
export type TokenKind =
  | 'identifier'
  | 'keyword'
  | 'number'
  | 'string'
  | 'comment'
  | 'operator'
  | 'punctuation';

export interface Token {
  kind: TokenKind;
  /** 原始文本（字符串含引号） */
  value: string;
  /** 行内 0-based 起止偏移，[start, end) */
  start: number;
  end: number;
}

/** 单行分析结果里的一条记录 */
export interface AnalyzedLineRef {
  name: string;
  kind: SymbolKind;
  refType: RefKind;
  /** 行内 0-based 起止偏移 */
  start: number;
  end: number;
  /** 语法推断还是语义服务升级的结果 */
  source: 'syntax' | 'semantic';
  /** 0–1，语法规则越确定越接近 1 */
  confidence: number;
}

/** 传给语言解析函数的上下文 */
export interface LineContext {
  line: string;
  languageId: string;
  tokens: Token[];
}

/**
 * 语言入口表的一项。
 *
 * 注意：词法细节（标识符字符集、注释/字符串定界符）属于语言模块内部实现，
 * 不放在表里；表只声明"语言 id + 关键字 + 可选钩子"。
 */
export interface LanguageAdapter {
  /** 该适配器负责的语言 id（如 typescript / typescriptreact） */
  languageIds: string[];
  /** 关键字：只用于"是不是关键字"的判断，不映射角色 */
  keywords?: string[];
  /** 上下文关键字：有时是关键字、有时是标识符（如 async / of / from） */
  softKeywords?: string[];
  /** 可选：覆盖通用 tokenizer（语言词法特殊时才提供） */
  tokenize?: (line: string, languageId: string) => Token[];
  /** 可选：整行/局部规则；返回 null 表示交给通用引擎 */
  classifyLine?: (tokens: Token[], context: LineContext) => AnalyzedLineRef[] | null;
  /**
   * 可选：语言特有的「找闭合」。不提供时用通用括号算法（unit.ts）。
   * 这是一个"待用工具"——只在需要跨行分析时调用，单行分析不会碰它。
   */
  findUnit?: UnitFinder;
}

export interface AnalyzeOptions {
  /** 是否包含声明（默认 true；只看"引用"时置 false） */
  includeDeclarations?: boolean;
}

/** 一段逻辑语句的边界（文档坐标，0-based 行） */
export interface UnitBoundary {
  startLine: number;
  endLine: number;
  /** 到边界仍然没闭合（括号/字符串/注释）就是 true */
  incomplete: boolean;
}

/**
 * 「找闭合」入口：给文档文本和起始行，返回这条逻辑语句的边界。
 * 语言可以覆盖（Python 缩进、JSX 标签等），默认用通用括号算法。
 */
export type UnitFinder = (documentText: string, line: number) => UnitBoundary | null;

/** 单行分析的完整结果（refs + 这一行是否不完整） */
export interface LineAnalysis {
  refs: AnalyzedLineRef[];
  /** 行内括号/字符串/注释没有闭合时 true；不完整也可以正常产出 refs */
  incomplete: boolean;
}

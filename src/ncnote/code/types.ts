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

/** 语义解析结果：kind + 是否声明位置（定义目标就是自身） */
export interface ResolvedSymbolInfo {
  kind?: string;
  isDeclaration?: boolean;
}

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

/**
 * 语义服务产出的"符号事实"：只有 kind 和位置，没有引用类型。
 * refType 固定留空，等 L2/L3 写出的结构记录来合并。
 */
export interface SemanticFact {
  name: string;
  kind: SymbolKind;
  start: number;
  end: number;
  confidence: 1;
  source: 'semantic';
  /** 语义记录永远没有 refType，等待合并 */
  refType?: undefined;
}

/** 单行分析的完整结果（refs + 这一行是否不完整） */
export interface LineAnalysis {
  refs: AnalyzedLineRef[];
  /** 行内括号/字符串/注释是否闭合，由语言自己判断 */
  incomplete: boolean;
  /** 语义事实（仅 analyzeLineWithSemantics 会填） */
  facts?: SemanticFact[];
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
 * 这是对外暴露的待用工具，语言也可以提供自己的实现。
 */
export type UnitFinder = (documentText: string, line: number) => UnitBoundary | null;

export interface AnalyzeOptions {
  /** 是否包含声明（默认 true；只看"引用"时置 false） */
  includeDeclarations?: boolean;
}

/** 需要语义/文档上下文的完整单行分析上下文（由 semantic.ts 提供） */
export interface SemanticLineContext {
  /** 0-based 行号 */
  line: number;
  /** 整篇文档文本，用于作用域判断 */
  documentText: string;
  /** 文档 key（uri）与版本，用于语言本地索引缓存 */
  documentKey?: string;
  documentVersion?: number;
  /** 行内偏移 → 语义信息（kind + isDeclaration） */
  resolveInfo: (position: number, name: string) => Promise<ResolvedSymbolInfo | undefined>;
}

/**
 * 语言入口表的一项。
 *
 * 约定：语言拥有自己的全部分析决策——
 * - 是否分词、用什么分词（可以用通用 tokenizer，也可以自己写）；
 * - 怎么过滤注释/字符串（可以直接调 c 系通用过滤，也可以自己处理）；
 * - 怎么判断不完整、怎么分类。
 * 引擎只负责分发和结果收敛，不替语言做这些决定。
 */
export interface LanguageAdapter {
  /** 该适配器负责的语言 id（如 typescript / typescriptreact） */
  languageIds: string[];
  /** 唯一的单行分析入口（同步、纯词法/语法） */
  analyzeLine: (line: string, options?: AnalyzeOptions) => LineAnalysis;
  /**
   * 可选：需要语义/文档上下文的完整单行分析。
   * semantic.ts 会优先用它；没有则退回 analyzeLine + enrich。
   */
  analyzeLineAsync?: (line: string, context: SemanticLineContext) => Promise<LineAnalysis>;
  /** 可选：语言自己的「找闭合」；不提供时由引擎退回通用 unit.ts */
  findUnit?: UnitFinder;
}

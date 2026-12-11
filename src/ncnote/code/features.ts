import type { RefKind, SymbolKind } from './kinds';

/**
 * 语言层只描述“自己能提供哪些查找功能、适用于哪些符号”。
 * 菜单文案、分组、展开方式都不属于语言层。
 */
export interface LanguageFeature {
  /** 语言无关的功能 id，由 provider 的菜单声明引用 */
  id: string;
  /** 适用于哪些符号 kind；空数组表示语句级功能 */
  appliesTo: SymbolKind[];
}

export interface FeatureSymbol {
  name: string;
  kind: SymbolKind;
  refType?: RefKind;
  start?: number;
  end?: number;
}

/** 所有功能统一返回“代码位置列表” */
export interface CodeLocation {
  path: string;
  /** 1-based */
  line: number;
  /** 1-based */
  column: number;
  endLine?: number;
  endColumn?: number;
  language?: string;
  symbol?: string;
}

export interface FeatureHandlerContext {
  languageId: string;
  featureId: string;
  symbol?: FeatureSymbol;
  /** 语句级功能的当前位置（1-based） */
  location?: CodeLocation;
  /** 当前文档全文，供语言实现做轻量扫描 */
  text?: string;
  /** 可选的来源文档，供语言实现使用 */
  documentUri?: string;
}

export type FeatureHandler = (
  context: FeatureHandlerContext,
) => Promise<CodeLocation[]>;

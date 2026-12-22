import type {
  AnalyzedLineRef,
  AnalyzeOptions,
  LanguageAdapter,
  LanguageLineContext,
  LineAnalysis,
  UnitBoundary,
} from './types';
import { getLanguageAdapter } from './languages';
import {
  DEFAULT_BOUNDARY_PROFILE,
  boundaryProfileFor,
  findUnit,
} from './boundary';
import { normalizeRefs } from './utils';

const EMPTY_CONTEXT = (text: string): LanguageLineContext => ({
  line: 0,
  documentText: text,
  resolveInfo: async () => undefined,
});

/**
 * 单行代码分析入口（唯一入口，异步）。
 *
 * 引擎只做三件事：按语言分发、调用语言自己的 analyzeLine、收敛结果。
 * 分词/过滤注释/判断不完整/分类/语义解析全部由语言模块决定。
 */
export async function analyzeLineWithMeta(
  text: string,
  languageId: string,
  context: LanguageLineContext = EMPTY_CONTEXT(text),
): Promise<LineAnalysis> {
  const adapter = getLanguageAdapter(languageId);
  if (!adapter) {
    return { refs: [], incomplete: false };
  }

  const result = await adapter.analyzeLine(text, context);
  return { refs: normalizeRefs(result.refs), incomplete: result.incomplete };
}

/** 兼容旧调用：只要 refs */
export async function analyzeLine(
  text: string,
  languageId: string,
  context: LanguageLineContext = EMPTY_CONTEXT(text),
): Promise<AnalyzedLineRef[]> {
  return (await analyzeLineWithMeta(text, languageId, context)).refs;
}

/** 保留参数类型导出；当前 adapter 入口已不需要 options */
export type { AnalyzeOptions };

/**
 * 「找闭合」：语言覆盖优先，否则用通用括号算法。
 * 这是一个待用工具，单行分析不会调用它。
 */
export function resolveUnit(
  documentText: string,
  line: number,
  languageId: string,
): UnitBoundary | null {
  const adapter = getLanguageAdapter(languageId);
  if (adapter?.findUnit) {
    return adapter.findUnit(documentText, line);
  }

  const profile = boundaryProfileFor(languageId) ?? DEFAULT_BOUNDARY_PROFILE;
  const unit = findUnit(
    documentText,
    { path: '', line: line + 1, column: 1 },
    profile,
  );
  if (!unit) {
    return null;
  }
  return {
    startLine: unit.line - 1,
    endLine: (unit.endLine ?? unit.line) - 1,
    incomplete: false,
  };
}

/** 判断一行能交给哪个语言适配器（供调用方决定是否分析） */
export function supportsLanguage(languageId: string): boolean {
  return Boolean(getLanguageAdapter(languageId));
}

export type { LanguageAdapter };

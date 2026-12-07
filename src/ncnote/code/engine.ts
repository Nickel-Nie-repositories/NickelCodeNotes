import type {
  AnalyzedLineRef,
  AnalyzeOptions,
  LanguageAdapter,
  LineAnalysis,
  UnitBoundary,
} from './types';
import { getLanguageAdapter } from './languages';
import { findUnitBoundary } from './unit';
import { normalizeRefs } from './utils';

/**
 * 单行代码分析入口（完整版）。
 *
 * 引擎只做三件事：按语言分发、调用语言自己的 analyzeLine、收敛结果。
 * 分词/过滤注释/判断不完整/分类规则全部由语言模块决定。
 */
export function analyzeLineWithMeta(
  text: string,
  languageId: string,
  options: AnalyzeOptions = {},
): LineAnalysis {
  const adapter = getLanguageAdapter(languageId);
  if (!adapter) {
    return { refs: [], incomplete: false };
  }

  const result = adapter.analyzeLine(text, options);
  return { refs: normalizeRefs(result.refs), incomplete: result.incomplete };
}

/** 兼容旧调用：只要 refs */
export function analyzeLine(
  text: string,
  languageId: string,
  options: AnalyzeOptions = {},
): AnalyzedLineRef[] {
  return analyzeLineWithMeta(text, languageId, options).refs;
}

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
  if (!adapter) {
    return findUnitBoundary(documentText, line);
  }
  return (adapter.findUnit ?? findUnitBoundary)(documentText, line);
}

/** 判断一行能交给哪个语言适配器（供调用方决定是否分析） */
export function supportsLanguage(languageId: string): boolean {
  return Boolean(getLanguageAdapter(languageId));
}

export type { LanguageAdapter };

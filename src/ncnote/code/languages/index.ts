import type { LanguageAdapter } from '../types';
import { buildFeatureActions, buildStatementFeatureActions } from '../features';
import type { CodeLocation, FeatureAction, FeatureHandlerContext, FeatureSymbol } from '../features';
import { cAdapter } from './c';
import { cppAdapter } from './cpp';
import { typescriptAdapter } from './typescript';

/**
 * 语言入口表：languageId → 适配器。
 * 加一门语言 = 新建一个解析模块 + 在这里加一行。
 */
export const LANGUAGE_ADAPTERS: Readonly<Record<string, LanguageAdapter>> = {
  c: cAdapter,
  cpp: cppAdapter,
  typescript: typescriptAdapter,
};

export function getLanguageAdapter(languageId: string): LanguageAdapter | undefined {
  return LANGUAGE_ADAPTERS[languageId];
}

export function supportedLanguages(): string[] {
  return Object.keys(LANGUAGE_ADAPTERS);
}

/** 供 webview/右键菜单使用：语言功能表 × 已分析符号 → 具体动作 */
export function buildLanguageFeatureActions(
  languageId: string,
  symbols: FeatureSymbol[],
): FeatureAction[] {
  const adapter = getLanguageAdapter(languageId);
  if (!adapter) {
    return [];
  }
  return [
    ...buildFeatureActions(adapter.features, symbols),
    ...buildStatementFeatureActions(adapter.features),
  ].map((action) => ({
    ...action,
    languageId,
  }));
}

/**
 * 执行语言功能：语言自己决定用 VS Code API、本地索引还是文本搜索；
 * 对外统一返回 CodeLocation[]。没有实现的 handler 返回空数组。
 */
export async function runLanguageFeature(
  languageId: string,
  featureId: string,
  symbol: FeatureSymbol | undefined,
  context: Omit<FeatureHandlerContext, 'languageId' | 'featureId' | 'symbol'> = {},
): Promise<CodeLocation[]> {
  const adapter = getLanguageAdapter(languageId);
  const handler = adapter?.featureHandlers?.[featureId];
  if (!handler) {
    return [];
  }
  return handler({ ...context, languageId, featureId, ...(symbol ? { symbol } : {}) });
}

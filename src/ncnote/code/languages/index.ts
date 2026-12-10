import type { LanguageAdapter } from '../types';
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

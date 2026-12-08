import type { LanguageAdapter } from '../types';
import { cAdapter } from './c';
import { typescriptAdapter } from './typescript';

/**
 * 语言入口表：languageId → 适配器。
 *
 * 加一门语言 = 新建一个解析模块 + 在这里加一行；语言自己的关键字表、
 * 角色判断都留在那个模块里。
 */
export const LANGUAGE_ADAPTERS: Readonly<Record<string, LanguageAdapter>> = {
  c: cAdapter,
  typescript: typescriptAdapter,
};

export function getLanguageAdapter(languageId: string): LanguageAdapter | undefined {
  return LANGUAGE_ADAPTERS[languageId];
}

export function supportedLanguages(): string[] {
  return Object.keys(LANGUAGE_ADAPTERS);
}

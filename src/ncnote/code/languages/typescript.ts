import type { AnalyzedLineRef, LanguageAdapter, Token } from '../types';

/**
 * TypeScript 的单行解析（函数库形式）。
 *
 * 目前只实现了几条最容易验证的规则，作为框架试水：
 * - function / class / interface / type / enum 声明
 * - const / let / var 变量声明
 * - 普通调用与 new
 *
 * TODO（后续按需补）：
 * - import / export / from
 * - 类型位置（: T、as T、extends、implements）
 * - 赋值左侧 write、右侧 read
 * - 成员访问/链式调用、装饰器、泛型调用
 */

/** 只用于"是不是关键字"；不承担"关键字 → 符号类型"的映射 */
const KEYWORDS = [
  'abstract',
  'any',
  'as',
  'asserts',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'declare',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'get',
  'if',
  'implements',
  'import',
  'in',
  'infer',
  'instanceof',
  'interface',
  'is',
  'keyof',
  'let',
  'module',
  'namespace',
  'new',
  'null',
  'of',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'set',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'unique',
  'unknown',
  'var',
  'void',
  'while',
  'with',
  'yield',
];

/** 上下文关键字：有时是标识符（这里是占位，解析函数自己判断） */
const SOFT_KEYWORDS = ['as', 'from', 'of', 'get', 'set', 'is', 'keyof', 'infer', 'asserts'];

const DECLARATION_KINDS: Record<string, string> = {
  function: 'function',
  class: 'class',
  interface: 'interface',
  type: 'typeAlias',
  enum: 'enum',
  namespace: 'namespace',
  module: 'module',
};

function isSignificant(token: Token): boolean {
  return token.kind !== 'comment' && token.kind !== 'string';
}

/** 从 list[start] 开始找下一个"可选标识符"，跳过 * 与修饰关键字 */
function findName(tokens: Token[], start: number): { token: Token; index: number } | null {
  let index = start;
  while (index < tokens.length) {
    const token = tokens[index];
    if (!token) {
      return null;
    }
    if (token.kind === 'operator' && token.value === '*') {
      index += 1;
      continue;
    }
    if (token.kind !== 'identifier') {
      return null;
    }
    return { token, index };
  }
  return null;
}

export function classifyTypeScriptLine(tokens: Token[]): AnalyzedLineRef[] {
  const list = tokens.filter(isSignificant);
  const refs: AnalyzedLineRef[] = [];
  const declared = new Set<number>();

  for (let index = 0; index < list.length; index += 1) {
    const token = list[index];
    if (!token) {
      continue;
    }

    // 声明：关键字 + 名字
    if (token.kind === 'keyword' && DECLARATION_KINDS[token.value]) {
      const found = findName(list, index + 1);
      if (found) {
        refs.push({
          name: found.token.value,
          kind: DECLARATION_KINDS[token.value] ?? 'unknown',
          refType: 'declaration',
          start: found.token.start,
          end: found.token.end,
          source: 'syntax',
          confidence: 1,
        });
        declared.add(found.index);
        index = found.index;
      }
      continue;
    }

    // 变量声明
    if (token.kind === 'keyword' && (token.value === 'const' || token.value === 'let' || token.value === 'var')) {
      const found = findName(list, index + 1);
      if (found) {
        refs.push({
          name: found.token.value,
          kind: 'variable',
          refType: 'declaration',
          start: found.token.start,
          end: found.token.end,
          source: 'syntax',
          confidence: 1,
        });
        declared.add(found.index);
        index = found.index;
      }
      continue;
    }

    if (token.kind !== 'identifier') {
      continue;
    }

    const previous = list[index - 1];
    const next = list[index + 1];
    const followedByCall = next?.kind === 'punctuation' && next.value === '(';

    // 已经作为声明名记录过的跳过
    if (declared.has(index)) {
      continue;
    }

    if (followedByCall) {
      const isConstruct = previous?.kind === 'keyword' && previous.value === 'new';
      refs.push({
        name: token.value,
        kind: 'unknown',
        refType: isConstruct ? 'construct' : 'call',
        start: token.start,
        end: token.end,
        source: 'syntax',
        confidence: isConstruct ? 0.9 : 0.6,
      });
    }
  }

  return refs;
}

export const typescriptAdapter: LanguageAdapter = {
  languageIds: ['typescript'],
  keywords: KEYWORDS,
  softKeywords: SOFT_KEYWORDS,
  classifyLine: (tokens) => classifyTypeScriptLine(tokens),
};

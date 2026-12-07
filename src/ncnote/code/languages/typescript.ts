import type { AnalyzedLineRef, AnalyzeOptions, LanguageAdapter, LineAnalysis, Token } from '../types';
import { CSTYLE_LEX, significantTokens, tokenizeLine } from '../tokenize';
import type { TokenizeOptions } from '../tokenize';
import { filterDeclarations, lineIsIncomplete } from '../utils';

/**
 * TypeScript 的单行解析（函数库形式，语言自己决定分词/过滤/规则）。
 *
 * 目前实现：
 * - function / class / interface / type / enum / namespace / module 声明
 * - const / let / var 变量声明
 * - 普通调用与 new
 *
 * TODO：import/export、类型位置、赋值读写、成员链、装饰器、解构。
 */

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

/** 上下文关键字仍按标识符处理（由解析函数按位置判断） */
const SOFT_KEYWORDS = ['as', 'from', 'of', 'get', 'set', 'is', 'keyof', 'infer', 'asserts'];

/** TS 复用 C 系词法预设（需要时可以在自己模块里覆盖） */
const TS_LEX: TokenizeOptions = CSTYLE_LEX;

const DECLARATION_KINDS: Record<string, string> = {
  function: 'function',
  class: 'class',
  interface: 'interface',
  type: 'typeAlias',
  enum: 'enum',
  namespace: 'namespace',
  module: 'module',
};

/** 从 start 开始找下一个可选标识符，跳过 * 与修饰关键字 */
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
  const list = tokens;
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

/** 语言自己的单行分析：自己分词、自己过滤、自己判断不完整 */
export function analyzeTypeScriptLine(
  line: string,
  options: AnalyzeOptions = {},
): LineAnalysis {
  const tokens = tokenizeLine(line, { ...TS_LEX, keywords: KEYWORDS, softKeywords: SOFT_KEYWORDS });
  const refs = classifyTypeScriptLine(significantTokens(tokens));
  return {
    refs: filterDeclarations(refs, options),
    incomplete: lineIsIncomplete(tokens),
  };
}

export const typescriptAdapter: LanguageAdapter = {
  languageIds: ['typescript'],
  analyzeLine: (line, options) => analyzeTypeScriptLine(line, options),
};

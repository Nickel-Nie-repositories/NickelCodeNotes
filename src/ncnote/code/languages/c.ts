import type { AnalyzedLineRef, AnalyzeOptions, LanguageAdapter, LineAnalysis, Token } from '../types';
import { significantTokens, tokenizeLine } from '../tokenize';
import type { TokenizeOptions } from '../tokenize';
import { filterDeclarations, lineIsIncomplete, nextMatches, prevMatches } from '../utils';

/**
 * C（过程式 C）的单行解析，框架与 TS 一致，规则按 C 的常见写法来。
 *
 * 目前实现：
 * - 预处理：#define NAME → macro 声明（#include 不产出符号）
 * - typedef ... Name; → typeAlias 声明
 * - struct/union/enum Name → 声明
 * - 类型关键字 + 名字（含 * 指针、多个类型修饰）→ 变量或函数声明
 * - 标识符后紧跟 ( → 调用
 *
 * TODO：多声明符、函数指针、宏参数、复合字面量、K&R 参数、全局初始化表达式。
 */

const C_KEYWORDS = [
  '_Bool',
  '_Complex',
  '_Imaginary',
  'auto',
  'break',
  'case',
  'char',
  'const',
  'continue',
  'default',
  'do',
  'double',
  'else',
  'enum',
  'extern',
  'float',
  'for',
  'goto',
  'if',
  'inline',
  'int',
  'long',
  'register',
  'restrict',
  'return',
  'short',
  'signed',
  'sizeof',
  'static',
  'struct',
  'switch',
  'typedef',
  'union',
  'unsigned',
  'void',
  'volatile',
  'while',
];

/** C 的词法：双斜杠行注释、块注释、双引号字符串、单引号字符 */
const C_LEX: TokenizeOptions = {
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: true },
  ],
};

const TYPE_KEYWORDS = new Set([
  'void',
  'char',
  'short',
  'int',
  'long',
  'float',
  'double',
  'signed',
  'unsigned',
  '_Bool',
  '_Complex',
  '_Imaginary',
  'const',
  'volatile',
  'static',
  'extern',
  'register',
  'auto',
  'restrict',
  'inline',
]);

const TAG_KEYWORDS: Record<string, string> = {
  struct: 'struct',
  union: 'union',
  enum: 'enum',
};

/** 跳过指针/类型修饰，找到下一个标识符（声明名） */
function findDeclarator(tokens: Token[], start: number): { token: Token; index: number } | null {
  let index = start;
  while (index < tokens.length) {
    const token = tokens[index];
    if (!token) {
      return null;
    }
    if (token.kind === 'operator' && (token.value === '*' || token.value === '&')) {
      index += 1;
      continue;
    }
    if (token.kind === 'keyword' && TYPE_KEYWORDS.has(token.value)) {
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

/** 找到下一个分号前的最后一个标识符（typedef 用） */
function lastIdentifierBeforeSemicolon(tokens: Token[], start: number): { token: Token; index: number } | null {
  let found: { token: Token; index: number } | null = null;
  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) {
      break;
    }
    if (token.kind === 'punctuation' && token.value === ';') {
      return found;
    }
    if (token.kind === 'identifier') {
      found = { token, index };
    }
  }
  return null;
}

export function classifyCLine(tokens: Token[]): AnalyzedLineRef[] {
  const list = tokens;
  const refs: AnalyzedLineRef[] = [];
  const declared = new Set<number>();

  const pushDeclaration = (token: Token, index: number, kind: string): void => {
    refs.push({
      name: token.value,
      kind,
      refType: 'declaration',
      start: token.start,
      end: token.end,
      source: 'syntax',
      confidence: 1,
    });
    declared.add(index);
  };

  for (let index = 0; index < list.length; index += 1) {
    const token = list[index];
    if (!token) {
      continue;
    }

    // 预处理指令：#define NAME
    if (token.kind === 'operator' && token.value === '#') {
      const directive = list[index + 1];
      if (directive?.kind === 'identifier' && directive.value === 'define') {
        const name = list[index + 2];
        if (name?.kind === 'identifier') {
          pushDeclaration(name, index + 2, 'macro');
          index += 2;
        }
      }
      continue;
    }

    // typedef ... Name;
    if (token.kind === 'keyword' && token.value === 'typedef') {
      const last = lastIdentifierBeforeSemicolon(list, index + 1);
      if (last) {
        pushDeclaration(last.token, last.index, 'typeAlias');
        index = last.index;
      }
      continue;
    }

    // struct/union/enum Name
    if (token.kind === 'keyword' && TAG_KEYWORDS[token.value]) {
      const name = list[index + 1];
      if (name?.kind === 'identifier') {
        pushDeclaration(name, index + 1, TAG_KEYWORDS[token.value] ?? 'unknown');
        index += 1;
      }
      continue;
    }

    // 类型关键字开头的声明：变量或函数
    if (token.kind === 'keyword' && TYPE_KEYWORDS.has(token.value)) {
      const found = findDeclarator(list, index + 1);
      if (found) {
        const isFunction = nextMatches(list, found.index, '(');
        pushDeclaration(found.token, found.index, isFunction ? 'function' : 'variable');
        index = found.index;
      }
      continue;
    }

    if (token.kind !== 'identifier') {
      continue;
    }

    if (declared.has(index)) {
      continue;
    }

    // 普通调用（obj->foo(...) / obj.foo(...) 也走这里，只是置信度略低）
    if (nextMatches(list, index, '(')) {
      const isMemberCall = prevMatches(list, index, '->') || prevMatches(list, index, '.');
      refs.push({
        name: token.value,
        kind: 'unknown',
        refType: 'call',
        start: token.start,
        end: token.end,
        source: 'syntax',
        confidence: isMemberCall ? 0.55 : 0.6,
      });
    }
  }

  return refs;
}

/** 语言自己的单行分析：自己分词、自己过滤、自己判断不完整 */
export function analyzeCLine(line: string, options: AnalyzeOptions = {}): LineAnalysis {
  const tokens = tokenizeLine(line, { ...C_LEX, keywords: C_KEYWORDS });
  const refs = classifyCLine(significantTokens(tokens));
  return {
    refs: filterDeclarations(refs, options),
    incomplete: lineIsIncomplete(tokens),
  };
}

export const cAdapter: LanguageAdapter = {
  languageIds: ['c'],
  analyzeLine: (line, options) => analyzeCLine(line, options),
};

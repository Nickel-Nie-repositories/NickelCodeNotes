import type { Token, TokenKind } from './types';

/** 通用 tokenizer 的可配置词法项（语言模块按需覆盖） */
export interface TokenizeOptions {
  /** 出现即视为关键字 */
  keywords?: readonly string[];
  /** 上下文关键字：不标成 keyword，仍按标识符处理 */
  softKeywords?: readonly string[];
  /** 行注释前缀，如 ['//', '#'] */
  lineComments?: readonly string[];
  /** 块注释的起止符，如 [['/*', '*\/']] */
  blockComments?: readonly (readonly [string, string])[];
  /** 字符串定界符；escape 默认 true（用 \ 转义） */
  strings?: readonly { open: string; close: string; escape?: boolean }[];
}

const DEFAULT_OPTIONS: Required<Pick<TokenizeOptions, 'lineComments' | 'blockComments' | 'strings'>> = {
  lineComments: ['//'],
  blockComments: [
    ['/*', '*/'],
    ['<!--', '-->'],
  ],
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: true },
    { open: '`', close: '`', escape: true },
  ],
};

/** C 系语言通用的词法预设：双斜杠行注释、块注释、引号/反引号字符串 */
export const CSTYLE_LEX: TokenizeOptions = {
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: true },
    { open: '`', close: '`', escape: true },
  ],
};

/** 标识符首字符 / 后续字符（Unicode + JS 常见的 $ 与连接符） */
const IDENTIFIER_START = /[\p{ID_Start}_$]/u;
const IDENTIFIER_PART = /[\p{ID_Continue}$\u200C\u200D]/u;

/** 多字符运算符，按长度从长到短匹配 */
const OPERATORS = [
  '>>>=',
  '===',
  '!==',
  '>>>',
  '**=',
  '&&=',
  '||=',
  '??=',
  '<<=',
  '>>=',
  '...',
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '::',
  '->',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '<<',
  '>>',
  '**',
  '++',
  '--',
];

const PUNCTUATION = new Set(['(', ')', '{', '}', '[', ']', ',', ';']);

const NUMBER_PATTERN = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)/;

/**
 * 通用单行 tokenizer。
 *
 * - 注释和字符串会产出 token（保留偏移），是否参与符号识别由上层决定；
 * - 语言特有规则（raw string、f-string、预处理指令等）由语言模块提供自己的
 *   `tokenize` 覆盖，不在这里堆 if。
 */
export function tokenizeLine(line: string, options: TokenizeOptions = {}): Token[] {
  const lineComments = options.lineComments ?? DEFAULT_OPTIONS.lineComments;
  const blockComments = options.blockComments ?? DEFAULT_OPTIONS.blockComments;
  const strings = options.strings ?? DEFAULT_OPTIONS.strings;
  const keywords = new Set(options.keywords ?? []);

  const tokens: Token[] = [];
  let index = 0;

  const push = (kind: TokenKind, start: number, end: number): void => {
    tokens.push({ kind, value: line.slice(start, end), start, end });
  };

  while (index < line.length) {
    const char = line[index] ?? '';
    const rest = line.slice(index);

    // 空白
    if (/\s/u.test(char)) {
      index += 1;
      continue;
    }

    // 行注释：吃到行尾
    const lineComment = lineComments.find((prefix) => rest.startsWith(prefix));
    if (lineComment) {
      push('comment', index, line.length);
      index = line.length;
      continue;
    }

    // 块注释：本行内找不到结束符就吃到行尾（单行分析的天然限制）
    let handledBlock = false;
    for (const [open, close] of blockComments) {
      if (!rest.startsWith(open)) {
        continue;
      }
      const closeAt = line.indexOf(close, index + open.length);
      const end = closeAt >= 0 ? closeAt + close.length : line.length;
      push('comment', index, end);
      index = end;
      handledBlock = true;
      break;
    }
    if (handledBlock) {
      continue;
    }

    // 字符串
    let handledString = false;
    for (const string of strings) {
      if (!rest.startsWith(string.open)) {
        continue;
      }
      const escape = string.escape !== false;
      let cursor = index + string.open.length;
      let closed = false;
      while (cursor < line.length) {
        if (escape && line[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (line.startsWith(string.close, cursor)) {
          cursor += string.close.length;
          closed = true;
          break;
        }
        cursor += 1;
      }
      push('string', index, closed ? cursor : line.length);
      index = closed ? cursor : line.length;
      handledString = true;
      break;
    }
    if (handledString) {
      continue;
    }

    // 数字
    const numberMatch = NUMBER_PATTERN.exec(rest);
    if (numberMatch) {
      push('number', index, index + numberMatch[0].length);
      index += numberMatch[0].length;
      continue;
    }

    // 标识符 / 关键字
    if (IDENTIFIER_START.test(char)) {
      let cursor = index + 1;
      while (cursor < line.length && IDENTIFIER_PART.test(line[cursor] ?? '')) {
        cursor += 1;
      }
      const value = line.slice(index, cursor);
      push(keywords.has(value) ? 'keyword' : 'identifier', index, cursor);
      index = cursor;
      continue;
    }

    // 多字符运算符
    const operator = OPERATORS.find((candidate) => rest.startsWith(candidate));
    if (operator) {
      push('operator', index, index + operator.length);
      index += operator.length;
      continue;
    }

    // 标点 / 其它单字符
    push(PUNCTUATION.has(char) ? 'punctuation' : 'operator', index, index + 1);
    index += 1;
  }

  return tokens;
}

/** 跳过注释/字符串后的"有效 token"（解析函数通常只看这些） */
export function significantTokens(tokens: Token[]): Token[] {
  return tokens.filter((token) => token.kind !== 'comment' && token.kind !== 'string');
}

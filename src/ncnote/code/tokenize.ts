import type { Token, TokenKind } from './types';
import type { BoundaryUnit } from './boundary';

export type BlockCommentNesting = 'flat' | 'nested';
export type BlockStyle = 'brace' | 'indent';
export type IndentationMode = 'none' | 'python';
export type NewlineMode = 'insignificant' | 'significant';
export type SemicolonInsertionMode = 'none' | 'asi' | 'go';

/** 行级 tokenizer 的文档原点；不提供时使用 path=''、line=1、column=1。 */
export interface TokenOrigin {
  path?: string;
  /** 1-based */
  line?: number;
  /** 1-based */
  column?: number;
  language?: string;
}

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
  /** 块注释是否允许嵌套 */
  blockCommentNesting?: BlockCommentNesting;
  /** 结构块的形态；python 式缩进块由 indentation 控制 */
  blockStyle?: BlockStyle;
  /** 行首缩进是否按 Python 式语义产生布局块 */
  indentation?: IndentationMode;
  /** 换行是否参与布局/语句边界判断 */
  newline?: NewlineMode;
  /** 分号插入规则：none、JS 风格 ASI 或 Go 式换行分号 */
  semicolonInsertion?: SemicolonInsertionMode;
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
  blockCommentNesting: 'flat',
  blockStyle: 'brace',
  indentation: 'none',
  newline: 'significant',
  semicolonInsertion: 'asi',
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
export function tokenizeLine(
  line: string,
  options: TokenizeOptions = {},
  origin: TokenOrigin = {},
): Token[] {
  const lineComments = options.lineComments ?? DEFAULT_OPTIONS.lineComments;
  const blockComments = options.blockComments ?? DEFAULT_OPTIONS.blockComments;
  const strings = options.strings ?? DEFAULT_OPTIONS.strings;
  const keywords = new Set(options.keywords ?? []);
  const softKeywords = new Set(options.softKeywords ?? []);

  const tokens: Token[] = [];
  let index = 0;

  const push = (kind: TokenKind, start: number, end: number): void => {
    tokens.push({
      kind,
      value: line.slice(start, end),
      start,
      end,
      range: {
        path: origin.path ?? '',
        line: origin.line ?? 1,
        column: (origin.column ?? 1) + start,
        endLine: origin.line ?? 1,
        endColumn: (origin.column ?? 1) + end,
        ...(origin.language ? { language: origin.language } : {}),
      },
    });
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
      let end = line.length;
      if (options.blockCommentNesting === 'nested') {
        let depth = 1;
        let cursor = index + open.length;
        while (cursor < line.length) {
          const nextOpen = line.indexOf(open, cursor);
          const nextClose = line.indexOf(close, cursor);
          if (nextOpen < 0 && nextClose < 0) {
            break;
          }
          if (nextOpen >= 0 && (nextClose < 0 || nextOpen < nextClose)) {
            depth += 1;
            cursor = nextOpen + open.length;
            continue;
          }
          depth -= 1;
          cursor = nextClose + close.length;
          if (depth === 0) {
            end = cursor;
            break;
          }
        }
      } else {
        const closeAt = line.indexOf(close, index + open.length);
        end = closeAt >= 0 ? closeAt + close.length : line.length;
      }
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
      push(
        softKeywords.has(value)
          ? 'identifier'
          : keywords.has(value)
            ? 'keyword'
            : 'identifier',
        index,
        cursor,
      );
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

interface UnitLine {
  /** 本行在 unit.text 内的起点 */
  start: number;
  /** 不含换行的行尾（CRLF 时不含 CR） */
  contentEnd: number;
  /** 含换行的行尾 */
  end: number;
  text: string;
  delimiter: string;
}

function splitUnitLines(text: string): UnitLine[] {
  const lines: UnitLine[] = [];
  let start = 0;
  while (start < text.length) {
    const lineEnd = text.indexOf('\n', start);
    const end = lineEnd < 0 ? text.length : lineEnd + 1;
    let contentEnd = lineEnd < 0 ? text.length : lineEnd;
    if (contentEnd > start && text[contentEnd - 1] === '\r') {
      contentEnd -= 1;
    }
    lines.push({
      start,
      contentEnd,
      end,
      text: text.slice(start, contentEnd),
      delimiter: text.slice(contentEnd, end),
    });
    start = end;
  }
  if (lines.length === 0) {
    lines.push({ start: 0, contentEnd: 0, end: 0, text: '', delimiter: '' });
  }
  return lines;
}

function createUnitRangeMapper(
  unit: BoundaryUnit,
): (start: number, end: number) => Token['range'] {
  const lineStarts = [0];
  for (let index = 0; index < unit.text.length; index += 1) {
    if (unit.text[index] === '\n') {
      lineStarts.push(index + 1);
    }
  }
  const position = (offset: number): { line: number; column: number } => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((lineStarts[middle] ?? 0) <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const lineIndex = low;
    const lineOffset = lineStarts[lineIndex] ?? 0;
    return {
      line: unit.range.line + lineIndex,
      column:
        lineIndex === 0
          ? unit.range.column + offset
          : offset - lineOffset + 1,
    };
  };
  return (start, end) => {
    const from = position(start);
    const to = position(end);
    return {
      path: unit.range.path,
      line: from.line,
      column: from.column,
      endLine: to.line,
      endColumn: to.column,
      ...(unit.range.language ? { language: unit.range.language } : {}),
    };
  };
}

function indentationWidth(value: string): number {
  let width = 0;
  for (const char of value) {
    if (char === ' ') {
      width += 1;
    } else if (char === '\t') {
      width = Math.floor(width / 8 + 1) * 8;
    } else {
      break;
    }
  }
  return width;
}

function isGoSemicolonEndToken(token: Token | undefined): boolean {
  if (!token) {
    return false;
  }
  if (
    token.kind === 'identifier' ||
    token.kind === 'number' ||
    token.kind === 'string'
  ) {
    return true;
  }
  if (token.kind === 'keyword') {
    return ['break', 'continue', 'fallthrough', 'return'].includes(token.value);
  }
  if (token.kind === 'operator') {
    return token.value === '++' || token.value === '--';
  }
  return (
    token.kind === 'punctuation' &&
    (token.value === ')' || token.value === ']' || token.value === '}')
  );
}

/**
 * 语句级 tokenizer。
 *
 * 输入是 boundary 产出的完整语句和已清除注释的文本；所有 token 的 range 都映射回文档。
 * 注释不再产出 token（输入已经洗掉注释）；新行、缩进和 Go 分号插入按词法配置产生。
 */
export function tokenizeUnit(unit: BoundaryUnit): Token[] {
  const options = unit.lexical;
  const tokens: Token[] = [];
  const lines = splitUnitLines(unit.text);
  const rangeAt = createUnitRangeMapper(unit);
  const lexical = options;
  const newlineSignificant = lexical.newline === 'significant';
  const pythonLayout = lexical.indentation === 'python';
  const goInsertion = lexical.semicolonInsertion === 'go';
  const initialIndent = Math.max(0, unit.range.column - 1);
  const indentStack = [initialIndent];
  let bracketDepth = 0;
  let continuation = false;

  const pushLayout = (
    kind: TokenKind,
    value: string,
    start: number,
    end: number,
  ): void => {
    tokens.push({ kind, value, start, end, range: rangeAt(start, end) });
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex]!;
    const continuedLine = continuation;
    continuation = false;
    const origin: TokenOrigin = {
      path: unit.range.path,
      line: unit.range.line + lineIndex,
      column: lineIndex === 0 ? unit.range.column : 1,
      ...(unit.range.language ? { language: unit.range.language } : {}),
    };
    const lineTokens = tokenizeLine(line.text, options, origin)
      .filter((token) => token.kind !== 'comment')
      .map((token) => ({
        ...token,
        start: token.start + line.start,
        end: token.end + line.start,
      }));

    const leading = /^[ \t]*/u.exec(line.text)?.[0] ?? '';
    const firstTokenStart =
      lineTokens[0]?.start ?? line.start + line.text.length;
    const lineHasCode = lineTokens.length > 0;

    if (
      pythonLayout &&
      lineIndex > 0 &&
      newlineSignificant &&
      lineHasCode &&
      bracketDepth === 0 &&
      !continuedLine
    ) {
      const indentWidth = indentationWidth(leading);
      if (indentWidth > (indentStack[indentStack.length - 1] ?? 0)) {
        indentStack.push(indentWidth);
        pushLayout(
          'indent',
          leading,
          line.start,
          firstTokenStart,
        );
      } else if (indentWidth < (indentStack[indentStack.length - 1] ?? 0)) {
        while (
          indentStack.length > 1 &&
          indentWidth < (indentStack[indentStack.length - 1] ?? 0)
        ) {
          indentStack.pop();
          pushLayout('dedent', '', firstTokenStart, firstTokenStart);
        }
        if (indentWidth > (indentStack[indentStack.length - 1] ?? 0)) {
          indentStack.push(indentWidth);
          pushLayout('indent', leading, line.start, firstTokenStart);
        }
      }
    }

    if (pythonLayout && lineTokens.length > 0) {
      const last = lineTokens[lineTokens.length - 1];
      if (last?.value === '\\' && line.delimiter) {
        lineTokens.pop();
        continuation = true;
      }
    }

    tokens.push(...lineTokens);

    for (const token of lineTokens) {
      if (token.kind === 'punctuation') {
        if (token.value === '(' || token.value === '[' || token.value === '{') {
          bracketDepth += 1;
        } else if (
          token.value === ')' ||
          token.value === ']' ||
          token.value === '}'
        ) {
          bracketDepth = Math.max(0, bracketDepth - 1);
        }
      }
    }

    const suppressedNewline =
      pythonLayout && (bracketDepth > 0 || continuation);
    if (line.delimiter) {
      if (goInsertion) {
        const last = lineTokens[lineTokens.length - 1];
        if (lineHasCode && isGoSemicolonEndToken(last)) {
          pushLayout(
            'punctuation',
            ';',
            line.contentEnd,
            line.contentEnd,
          );
        }
      } else if (newlineSignificant && !suppressedNewline && lineHasCode) {
        pushLayout('newline', line.delimiter, line.contentEnd, line.end);
      } else if (
        newlineSignificant &&
        !pythonLayout &&
        line.delimiter
      ) {
        pushLayout('newline', line.delimiter, line.contentEnd, line.end);
      }
    }

  }

  if (pythonLayout) {
    while (indentStack.length > 1) {
      indentStack.pop();
      pushLayout('dedent', '', unit.text.length, unit.text.length);
    }
  }

  if (goInsertion) {
    const last = tokens[tokens.length - 1];
    if (isGoSemicolonEndToken(last)) {
      pushLayout('punctuation', ';', unit.text.length, unit.text.length);
    }
  }

  return tokens;
}

/** 跳过注释/字符串后的"有效 token"（解析函数通常只看这些） */
export function significantTokens(tokens: Token[]): Token[] {
  return tokens.filter((token) => token.kind !== 'comment' && token.kind !== 'string');
}

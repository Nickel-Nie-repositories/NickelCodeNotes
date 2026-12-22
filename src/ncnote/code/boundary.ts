import type { CodeLocation, FeatureHandlerContext } from './features';
import type { TokenizeOptions } from './tokenize';
import { CSTYLE_LEX, tokenizeLine } from './tokenize';
import { C_LEX } from './languages/c.lex';
import { CPP_LEX } from './languages/cpp.lex';

/**
 * 结构定界引擎。
 *
 * 这一层不解析字符串内容，不判断正则/除法，也不处理宏和条件编译。
 * 它只从输入范围出发做局部扫描：找最小语句单元、所在块、下一行和清理本行注释。
 *
 * 所有对外查询都以 CodeLocation 作为范围类型：单点位置按零长度范围处理，
 * 输出的范围始终补全 endLine/endColumn，结束位置为半开区间。
 */

export type LexicalProfile = TokenizeOptions;

/** 行为形态的有限枚举。以后加 Python 等语言只加枚举/表项，不注入回调。 */
export type IndentMode = 'none' | 'python';
export type BlockShape = 'brace';
export type StatementShape = 'semicolon' | 'asi';

export interface BoundaryProfile {
  /** 与词法层共用的唯一词法说明书；数组字段属于语言描述，不是 hook */
  lexical: LexicalProfile;
  indent: IndentMode;
  blocks: BlockShape;
  statements: StatementShape;
}

const C_BOUNDARY_PROFILE: BoundaryProfile = {
  lexical: C_LEX,
  indent: 'none',
  blocks: 'brace',
  statements: 'semicolon',
};

const CPP_BOUNDARY_PROFILE: BoundaryProfile = {
  lexical: CPP_LEX,
  indent: 'none',
  blocks: 'brace',
  statements: 'semicolon',
};

const TS_BOUNDARY_PROFILE: BoundaryProfile = {
  lexical: CSTYLE_LEX,
  indent: 'none',
  blocks: 'brace',
  statements: 'asi',
};

export const DEFAULT_BOUNDARY_PROFILE = C_BOUNDARY_PROFILE;

const BOUNDARY_PROFILES: Readonly<Record<string, BoundaryProfile>> = {
  c: C_BOUNDARY_PROFILE,
  cpp: CPP_BOUNDARY_PROFILE,
  typescript: TS_BOUNDARY_PROFILE,
};

export function boundaryProfileFor(languageId: string): BoundaryProfile | undefined {
  return BOUNDARY_PROFILES[languageId];
}

/** 一个被找到的结构块。range 从开符开始，结束于闭符之后。 */
export interface BlockSpan {
  range: CodeLocation;
  open: { line: number; column: number };
  close: { line: number; column: number } | null;
  complete: boolean;
}

/** 清理一行的结果。range 是原行的范围，text 是去注释后的行文本。 */
export interface LineCleanup {
  range: CodeLocation;
  text: string;
  removed: CodeLocation[];
}

interface NormalizedRange {
  input: CodeLocation;
  start: number;
  end: number;
}

interface BlockCommentState {
  open: string;
  close: string;
}

/** 源码扫描状态：行注释和字符串都在行内结束；块注释可以跨行。 */
interface ScanState {
  block: BlockCommentState | null;
}

// ---------------------------------------------------------------------------
// 位置和范围
// ---------------------------------------------------------------------------

function lineStartOffset(text: string, line: number): number | null {
  if (line < 1) {
    return null;
  }
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf('\n', offset);
    if (next < 0) {
      return null;
    }
    offset = next + 1;
  }
  return offset;
}

function lineContentEnd(text: string, start: number): number {
  let end = text.indexOf('\n', start);
  if (end < 0) {
    end = text.length;
  }
  if (end > start && text[end - 1] === '\r') {
    end -= 1;
  }
  return end;
}

function offsetToPosition(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') {
      line += 1;
      lineStart = index + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

function normalizeRange(text: string, input: CodeLocation): NormalizedRange | null {
  const startLine = input.line;
  const startLineStart = lineStartOffset(text, startLine);
  if (startLineStart === null) {
    return null;
  }
  const startLineEnd = lineContentEnd(text, startLineStart);
  const startColumn = Math.max(1, input.column);
  const start = Math.min(startLineStart + startColumn - 1, startLineEnd);

  const endLine = input.endLine ?? startLine;
  const endLineStart = lineStartOffset(text, endLine);
  if (endLineStart === null) {
    return null;
  }
  const endLineEnd = lineContentEnd(text, endLineStart);
  const endColumn = input.endColumn ?? (input.endLine === undefined ? startColumn : 1);
  const end = Math.min(endLineStart + Math.max(0, endColumn - 1), endLineEnd);
  if (end < start) {
    return null;
  }
  return { input, start, end };
}

function rangeAt(input: CodeLocation, text: string, start: number, end: number): CodeLocation {
  const startPosition = offsetToPosition(text, start);
  const endPosition = offsetToPosition(text, end);
  return {
    path: input.path,
    line: startPosition.line,
    column: startPosition.column,
    endLine: endPosition.line,
    endColumn: endPosition.column,
    ...(input.language ? { language: input.language } : {}),
  };
}

// ---------------------------------------------------------------------------
// 词法状态：只做跳过，不解析字符串内容
// ---------------------------------------------------------------------------

function lineCommentPrefix(rest: string, profile: BoundaryProfile): string | undefined {
  return profile.lexical.lineComments?.find((prefix) => rest.startsWith(prefix));
}

function blockCommentAt(
  rest: string,
  profile: BoundaryProfile,
): readonly [string, string] | undefined {
  return profile.lexical.blockComments?.find(([open]) => rest.startsWith(open));
}

function stringAt(
  rest: string,
  profile: BoundaryProfile,
): { open: string; close: string; escape?: boolean } | undefined {
  return profile.lexical.strings?.find((string) => rest.startsWith(string.open));
}

/**
 * offset 是否落在行内字符串或行注释里。
 * 这里只是为了让块注释边界判断不把字符串/行注释里的注释定界符当边界，
 * 不拆字符串内部结构。
 */
function isInsideStringOrLineComment(
  text: string,
  offset: number,
  profile: BoundaryProfile,
): boolean {
  const position = offsetToPosition(text, offset);
  const lineStart = lineStartOffset(text, position.line);
  if (lineStart === null) {
    return false;
  }
  const lineEnd = lineContentEnd(text, lineStart);
  const local = offset - lineStart;
  const lineText = text.slice(lineStart, lineEnd);
  for (const token of tokenizeLine(lineText, profile.lexical)) {
    if (local < token.start || local >= token.end) {
      continue;
    }
    if (token.kind === 'string') {
      return true;
    }
    if (
      token.kind === 'comment' &&
      profile.lexical.lineComments?.some((prefix) => token.value.startsWith(prefix))
    ) {
      return true;
    }
  }
  return false;
}

function lastCodeDelimiter(
  text: string,
  token: string,
  before: number,
  profile: BoundaryProfile,
): number {
  let from = before;
  while (from >= 0) {
    const found = text.lastIndexOf(token, from);
    if (found < 0) {
      return -1;
    }
    if (!isInsideStringOrLineComment(text, found, profile)) {
      return found;
    }
    from = found - 1;
  }
  return -1;
}

/**
 * 判断 offset 之前最近的块注释状态。
 *
 * 只找最近的块注释边界；字符串和行注释里的注释样式不参与判断。
 * 对当前支持的 C 系语言这是纯文本边界查询，不构建全文状态。
 */
function blockStateBefore(
  text: string,
  offset: number,
  profile: BoundaryProfile,
): BlockCommentState | null {
  let latest = -1;
  let state: BlockCommentState | null = null;
  for (const [open, close] of profile.lexical.blockComments ?? []) {
    const from = Math.max(0, offset - 1);
    const openAt = lastCodeDelimiter(text, open, from, profile);
    const closeAt = lastCodeDelimiter(text, close, from, profile);
    if (openAt > latest) {
      latest = openAt;
      state = { open, close };
    }
    if (closeAt > latest) {
      latest = closeAt;
      state = null;
    }
  }
  return state;
}

/**
 * 扫描一行中的代码字符；注释和字符串作为整体跳过。
 * onCode 收到行内索引和字符。返回时 state 已经反映本行结束后的块注释状态。
 */
function scanLineCode(
  lineText: string,
  startIndex: number,
  state: ScanState,
  profile: BoundaryProfile,
  onCode: (column: number, char: string) => void,
): void {
  let index = startIndex;
  while (index < lineText.length) {
    if (state.block) {
      const closeAt = lineText.indexOf(state.block.close, index);
      if (closeAt < 0) {
        return;
      }
      index = closeAt + state.block.close.length;
      state.block = null;
      continue;
    }

    const rest = lineText.slice(index);
    if (lineCommentPrefix(rest, profile)) {
      return;
    }

    const block = blockCommentAt(rest, profile);
    if (block) {
      const [open, close] = block;
      const closeAt = lineText.indexOf(close, index + open.length);
      if (closeAt < 0) {
        state.block = { open, close };
        return;
      }
      index = closeAt + close.length;
      continue;
    }

    const string = stringAt(rest, profile);
    if (string) {
      const escape = string.escape !== false;
      let cursor = index + string.open.length;
      while (cursor < lineText.length) {
        if (escape && lineText[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (lineText.startsWith(string.close, cursor)) {
          cursor += string.close.length;
          break;
        }
        cursor += 1;
      }
      index = cursor;
      continue;
    }

    const char = lineText[index] ?? '';
    if (/\s/u.test(char)) {
      index += 1;
      continue;
    }

    onCode(index, char);
    index += 1;
  }
}

type CodeCharVisitor = (offset: number, char: string) => boolean;

/** 从 offset（不含）起向回遍历代码字符；注释和字符串整体跳过。 */
function forEachCodeCharBackward(
  text: string,
  offset: number,
  profile: BoundaryProfile,
  visit: CodeCharVisitor,
): void {
  let line = offsetToPosition(text, offset).line;
  for (; line >= 1; line -= 1) {
    const lineStart = lineStartOffset(text, line);
    if (lineStart === null) {
      continue;
    }
    const lineEnd = lineContentEnd(text, lineStart);
    const lineText = text.slice(lineStart, lineEnd);
    const state: ScanState = {
      block: blockStateBefore(text, lineStart, profile),
    };
    const chars: Array<{ offset: number; char: string }> = [];
    scanLineCode(lineText, 0, state, profile, (column, char) => {
      const absolute = lineStart + column;
      if (absolute < offset) {
        chars.push({ offset: absolute, char });
      }
    });
    for (let index = chars.length - 1; index >= 0; index -= 1) {
      const item = chars[index]!;
      if (visit(item.offset, item.char)) {
        return;
      }
    }
  }
}

/** 从 offset（含）起向前遍历代码字符；注释和字符串整体跳过。 */
function forEachCodeCharForward(
  text: string,
  offset: number,
  profile: BoundaryProfile,
  visit: CodeCharVisitor,
): void {
  let line = offsetToPosition(text, offset).line;
  let first = true;

  while (lineStartOffset(text, line) !== null) {
    const lineStart = lineStartOffset(text, line)!;
    const lineEnd = lineContentEnd(text, lineStart);
    const lineText = text.slice(lineStart, lineEnd);
    const state: ScanState = {
      block: blockStateBefore(text, lineStart, profile),
    };
    const scanStart = first ? Math.max(0, offset - lineStart) : 0;
    const chars: Array<{ offset: number; char: string }> = [];
    scanLineCode(lineText, scanStart, state, profile, (column, char) => {
      chars.push({ offset: lineStart + column, char });
    });
    for (const item of chars) {
      if (item.offset >= offset && visit(item.offset, item.char)) {
        return;
      }
    }
    first = false;
    line += 1;
  }
}

/** 跳过空白和注释；用于把语句起点移到第一个真正的代码字符。 */
function skipTrivia(text: string, start: number, profile: BoundaryProfile): number {
  let index = start;
  while (index < text.length) {
    const char = text[index] ?? '';
    if (/\s/u.test(char)) {
      index += 1;
      continue;
    }
    const rest = text.slice(index);
    if (lineCommentPrefix(rest, profile)) {
      const nextLine = text.indexOf('\n', index);
      index = nextLine < 0 ? text.length : nextLine + 1;
      continue;
    }
    const block = blockCommentAt(rest, profile);
    if (block) {
      const closeAt = text.indexOf(block[1], index + block[0].length);
      if (closeAt < 0) {
        return text.length;
      }
      index = closeAt + block[1].length;
      continue;
    }
    break;
  }
  return index;
}

// ---------------------------------------------------------------------------
// 最小单元
// ---------------------------------------------------------------------------

/**
 * 判断 boundary 之前直到上一个语句/块边界之间，是否存在未配对的圆/方括号。
 * 用于区分 `for (;;)` 头里的分号与外层语句分号；只向回看到前一个边界。
 */
function hasUnmatchedBracketBefore(
  text: string,
  boundary: number,
  profile: BoundaryProfile,
): boolean {
  let paren = 0;
  let bracket = 0;
  let found = false;

  forEachCodeCharBackward(text, boundary, profile, (_offset, char) => {
    if (char === ')') {
      paren += 1;
      return false;
    }
    if (char === ']') {
      bracket += 1;
      return false;
    }
    if (char === '(') {
      if (paren > 0) {
        paren -= 1;
      } else {
        found = true;
        return true;
      }
      return false;
    }
    if (char === '[') {
      if (bracket > 0) {
        bracket -= 1;
      } else {
        found = true;
        return true;
      }
      return false;
    }
    if (
      paren === 0 &&
      bracket === 0 &&
      (char === ';' || char === '{' || char === '}')
    ) {
      return true;
    }
    return false;
  });
  return found;
}

/**
 * 从输入点向左找当前语句的起点。
 *
 * 从输入点向回扫描到最近的语句/块边界；如果遇到的分号处在未闭合的
 * `(`/`[` 内，就跳过它继续向回找外层边界。只回溯到当前语句/块，不预扫全文。
 */
function findStatementStart(text: string, offset: number, profile: BoundaryProfile): number {
  let paren = 0;
  let bracket = 0;
  let start: number | null = null;

  forEachCodeCharBackward(text, offset, profile, (position, char) => {
    if (char === ')') {
      paren += 1;
      return false;
    }
    if (char === ']') {
      bracket += 1;
      return false;
    }
    if (char === '(') {
      if (paren > 0) {
        paren -= 1;
      }
      return false;
    }
    if (char === '[') {
      if (bracket > 0) {
        bracket -= 1;
      }
      return false;
    }

    if (paren > 0 || bracket > 0) {
      return false;
    }

    if (char === '{' || char === '}') {
      start = skipTrivia(text, position + 1, profile);
      return true;
    }
    if (char === ';' && !hasUnmatchedBracketBefore(text, position, profile)) {
      start = skipTrivia(text, position + 1, profile);
      return true;
    }
    return false;
  });

  return start ?? skipTrivia(text, 0, profile);
}

/**
 * 向左找所有包含 point 的未配对 `{`。
 * 结果按从内到外返回；注释和字符串中的花括号由词法扫描跳过。
 */
function findOpenBraces(
  text: string,
  offset: number,
  profile: BoundaryProfile,
): number[] {
  const open: number[] = [];
  let depth = 0;
  forEachCodeCharBackward(text, offset, profile, (_position, char) => {
    if (char === '}') {
      depth += 1;
    } else if (char === '{') {
      if (depth === 0) {
        open.push(_position);
      } else {
        depth -= 1;
      }
    }
    return false;
  });
  return open;
}

/** 从开符向右找匹配的闭符；找不到时返回 null。 */
function findCloseBrace(
  text: string,
  openOffset: number,
  profile: BoundaryProfile,
): number | null {
  let depth = 0;
  let close: number | null = null;
  forEachCodeCharForward(text, openOffset, profile, (position, char) => {
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        close = position;
        return true;
      }
    }
    return false;
  });
  return close;
}

/**
 * 从语句起点向右找结束位置。
 *
 * - 深度为 0 的分号立即结束；
 * - 如果深度为 0 的 `}` 是外层块的闭符，不把它并入语句，在它之前结束；
 * - 没有分号的控制块/函数块按行尾的 `}` 结束；
 * - 字符、注释由扫描状态跳过，不解析字符串内部。
 */
function findUnitEnd(text: string, start: number, profile: BoundaryProfile): number {
  const startPosition = offsetToPosition(text, start);
  let line = startPosition.line;
  let lineStart = lineStartOffset(text, line) ?? 0;
  let lineEnd = lineContentEnd(text, lineStart);
  const state: ScanState = { block: blockStateBefore(text, start, profile) };

  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let lastCode = start - 1;
  let lastCodeChar = '';

  while (lineStart < text.length) {
    const lineText = text.slice(lineStart, lineEnd);
    let scanStart = line === startPosition.line ? start - lineStart : 0;
    if (scanStart < 0) {
      scanStart = 0;
    }

    let stopAt: number | null = null;
    scanLineCode(lineText, scanStart, state, profile, (column, char) => {
      if (stopAt !== null) {
        return;
      }
      const absolute = lineStart + column;

      if (char === '}' && brace === 0) {
        stopAt = lastCode >= start ? lastCode + 1 : start;
        return;
      }

      lastCode = absolute;
      lastCodeChar = char;

      if (char === '(') {
        paren += 1;
      } else if (char === ')') {
        paren = Math.max(0, paren - 1);
      } else if (char === '[') {
        bracket += 1;
      } else if (char === ']') {
        bracket = Math.max(0, bracket - 1);
      } else if (char === '{') {
        brace += 1;
      } else if (char === '}') {
        brace = Math.max(0, brace - 1);
      }

      if (char === ';' && paren === 0 && bracket === 0 && brace === 0) {
        stopAt = absolute + 1;
      }
    });

    if (stopAt !== null) {
      return stopAt;
    }

    // 到块尾且没有外层闭符时，控制块/函数块以行尾 `}` 结束。
    if (brace === 0 && paren === 0 && bracket === 0 && lastCodeChar === '}') {
      return lastCode + 1;
    }

    // 没有分号的 ASI 语言：在行尾结束，不继续吃掉下一行。
    if (
      profile.statements === 'asi' &&
      brace === 0 &&
      paren === 0 &&
      bracket === 0 &&
      lastCode >= start &&
      !/[=+\-*/%&|^?:.,([{]/u.test(lastCodeChar)
    ) {
      return lastCode + 1;
    }

    line += 1;
    lineStart = lineStartOffset(text, line) ?? text.length;
    if (lineStart >= text.length) {
      break;
    }
    lineEnd = lineContentEnd(text, lineStart);
  }

  return Math.max(start, lastCode + 1);
}

/**
 * 找包含输入范围的最小语句/逻辑单元。
 *
 * 单点落在语句内时，起点回溯到语句起点，终点停在分号或该语句自身的结束边界；
 * 不会因为后面有 `}` 就把外层块或分号后的反花括号并入。
 */
export function findUnit(
  text: string,
  input: CodeLocation,
  profile: BoundaryProfile = DEFAULT_BOUNDARY_PROFILE,
): CodeLocation | null {
  const range = normalizeRange(text, input);
  if (!range) {
    return null;
  }
  const start = findStatementStart(text, range.start, profile);
  if (start >= text.length || start > range.start) {
    return null;
  }
  const end = findUnitEnd(text, start, profile);
  return rangeAt(input, text, start, end);
}

// ---------------------------------------------------------------------------
// 所在块
// ---------------------------------------------------------------------------

/**
 * 返回包含输入范围的块链，外层到内层。
 * 单点位于闭符上时也会包含该闭符对应的块（扫描从点之前开始）。
 */
export function findBlocks(
  text: string,
  input: CodeLocation,
  profile: BoundaryProfile = DEFAULT_BOUNDARY_PROFILE,
): BlockSpan[] {
  const range = normalizeRange(text, input);
  if (!range) {
    return [];
  }

  const opens = findOpenBraces(text, range.start, profile);
  if (opens.length === 0) {
    return [];
  }

  const blocks: BlockSpan[] = [];
  for (const openOffset of opens) {
    const closeOffset = findCloseBrace(text, openOffset, profile);
    const openPosition = offsetToPosition(text, openOffset);
    const closePosition =
      closeOffset === null ? null : offsetToPosition(text, closeOffset);
    blocks.push({
      range: rangeAt(input, text, openOffset, (closeOffset ?? text.length - 1) + 1),
      open: openPosition,
      close: closePosition,
      complete: closeOffset !== null,
    });
  }

  return blocks.reverse();
}

// ---------------------------------------------------------------------------
// 下一行
// ---------------------------------------------------------------------------

/**
 * 找当前完整单元结束后的下一行所在的最小单元。
 * 只使用 findUnit 的局部扫描，不预扫全文。
 */
export function findNextLine(
  text: string,
  input: CodeLocation,
  profile: BoundaryProfile = DEFAULT_BOUNDARY_PROFILE,
): CodeLocation | null {
  const unit = findUnit(text, input, profile);
  if (!unit || unit.endLine === undefined) {
    return null;
  }

  const nextLine = unit.endLine + 1;
  const nextLineStart = lineStartOffset(text, nextLine);
  const nextCode = firstCodeInLine(text, nextLine, profile);
  if (nextLineStart === null || nextCode === null) {
    return null;
  }

  return findUnit(
    text,
    { ...input, line: nextLine, column: nextCode - nextLineStart + 1, endLine: undefined, endColumn: undefined },
    profile,
  );
}

/** 下一行第一个真正的代码字符位置；跳过缩进、行注释和块注释。 */
function firstCodeInLine(
  text: string,
  line: number,
  profile: BoundaryProfile,
): number | null {
  const lineStart = lineStartOffset(text, line);
  if (lineStart === null) {
    return null;
  }
  const lineEnd = lineContentEnd(text, lineStart);
  const lineText = text.slice(lineStart, lineEnd);
  const state: ScanState = {
    block: blockStateBefore(text, lineStart, profile),
  };
  let found: number | null = null;
  scanLineCode(lineText, 0, state, profile, (column) => {
    if (found === null) {
      found = lineStart + column;
    }
  });
  return found;
}

// ---------------------------------------------------------------------------
// 行注释清理
// ---------------------------------------------------------------------------

function lineString(text: string, line: number): { start: number; end: number; value: string } | null {
  const start = lineStartOffset(text, line);
  if (start === null) {
    return null;
  }
  const end = lineContentEnd(text, start);
  return { start, end, value: text.slice(start, end) };
}

/**
 * 清理输入点所在行的注释。
 *
 * 只按词法状态跳过字符串整体，不解析字符串内容；块注释可以跨行。
 * 如果本行整行都落在块注释内，返回的 text 为空。
 */
export function stripLineComments(
  text: string,
  input: CodeLocation,
  profile: BoundaryProfile = DEFAULT_BOUNDARY_PROFILE,
): LineCleanup | null {
  const line = lineString(text, input.line);
  if (!line) {
    return null;
  }

  const removed: Array<[number, number]> = [];
  const state: ScanState = {
    block: blockStateBefore(text, line.start, profile),
  };
  const lineText = line.value;
  let index = 0;

  while (index < lineText.length) {
    if (state.block) {
      const closeAt = lineText.indexOf(state.block.close, index);
      if (closeAt < 0) {
        removed.push([index, lineText.length]);
        index = lineText.length;
        break;
      }
      const end = closeAt + state.block.close.length;
      removed.push([index, end]);
      index = end;
      state.block = null;
      continue;
    }

    const rest = lineText.slice(index);
    if (lineCommentPrefix(rest, profile)) {
      removed.push([index, lineText.length]);
      index = lineText.length;
      break;
    }

    const block = blockCommentAt(rest, profile);
    if (block) {
      const [open, close] = block;
      const closeAt = lineText.indexOf(close, index + open.length);
      if (closeAt < 0) {
        removed.push([index, lineText.length]);
        index = lineText.length;
        state.block = { open, close };
        break;
      }
      const end = closeAt + close.length;
      removed.push([index, end]);
      index = end;
      continue;
    }

    const string = stringAt(rest, profile);
    if (string) {
      const escape = string.escape !== false;
      let cursor = index + string.open.length;
      while (cursor < lineText.length) {
        if (escape && lineText[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (lineText.startsWith(string.close, cursor)) {
          cursor += string.close.length;
          break;
        }
        cursor += 1;
      }
      index = cursor;
      continue;
    }

    index += 1;
  }

  let cleanText = lineText;
  for (let i = removed.length - 1; i >= 0; i -= 1) {
    const [start, end] = removed[i]!;
    cleanText = `${cleanText.slice(0, start)}${' '.repeat(end - start)}${cleanText.slice(end)}`;
  }
  cleanText = cleanText.trimEnd();

  return {
    range: rangeAt(input, text, line.start, line.end),
    text: cleanText,
    removed: removed.map(([start, end]) =>
      rangeAt(input, text, line.start + start, line.start + end),
    ),
  };
}

// ---------------------------------------------------------------------------
// 兼容语言功能表：expandNext
// ---------------------------------------------------------------------------

/** 功能层适配器；核心范围查询仍由上面的函数提供。 */
export async function expandNextStatement(
  context: FeatureHandlerContext,
): Promise<CodeLocation[]> {
  const location = context.location;
  const text = context.text;
  if (!location || !text) {
    return [];
  }
  const profile = boundaryProfileFor(context.languageId);
  if (!profile) {
    return [];
  }
  const next = findNextLine(text, location, profile);
  if (!next) {
    return [];
  }
  return [
    {
      path: location.path,
      line: next.line,
      column: next.column,
      language: context.languageId,
    },
  ];
}

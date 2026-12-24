import type { CodeLocation, FeatureHandlerContext } from './features';
import type { TokenizeOptions } from './tokenize';
import { tokenizeLine } from './tokenize';
import { C_LEX } from './languages/c.lex';
import { CPP_LEX } from './languages/cpp.lex';
import { TS_LEX } from './languages/typescript.lex';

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

export interface BoundaryProfile {
  /** 与词法层共用的唯一词法说明书；数组字段属于语言描述，不是 hook */
  lexical: LexicalProfile;
}

const C_BOUNDARY_PROFILE: BoundaryProfile = {
  lexical: C_LEX,
};

const CPP_BOUNDARY_PROFILE: BoundaryProfile = {
  lexical: CPP_LEX,
};

const TS_BOUNDARY_PROFILE: BoundaryProfile = {
  lexical: TS_LEX,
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

/**
 * 一个完整语句边界及其去注释文本，作为语句级 tokenizer 的输入。
 *
 * text 和 source 等长：注释字符被替换为空格，换行原样保留，因此 token 位置可以
 * 直接映射回原文。lexical 是生成这个单元时使用的词法配置。
 */
export interface BoundaryUnit {
  range: CodeLocation;
  /** 原语句文本（含注释） */
  source: string;
  /** 去注释文本，注释位置替换为空格，换行保留 */
  text: string;
  /** 被清除的注释范围 */
  removed: CodeLocation[];
  lexical: LexicalProfile;
}

interface NormalizedRange {
  input: CodeLocation;
  start: number;
  end: number;
}

interface BlockCommentState {
  open: string;
  close: string;
  depth: number;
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
 * 判断 offset 之前的块注释状态。
 *
 * flat 只找最近的块注释边界；nested 需要反向抵消嵌套深度。
 * 字符串和行注释里的注释样式不参与判断；不建立全文索引，但嵌套模式会反向扫描块注释边界。
 */
function blockStateBefore(
  text: string,
  offset: number,
  profile: BoundaryProfile,
): BlockCommentState | null {
  if (profile.lexical.blockCommentNesting === 'nested') {
    return nestedBlockStateBefore(text, offset, profile);
  }

  let latest = -1;
  let state: BlockCommentState | null = null;
  for (const [open, close] of profile.lexical.blockComments ?? []) {
    const from = Math.max(0, offset - 1);
    const openAt = lastCodeDelimiter(text, open, from, profile);
    const closeAt = lastCodeDelimiter(text, close, from, profile);
    if (openAt > latest) {
      latest = openAt;
      state = { open, close, depth: 1 };
    }
    if (closeAt > latest) {
      latest = closeAt;
      state = null;
    }
  }
  return state;
}

/**
 * 嵌套块注释的状态。
 *
 * 反向扫描：晚出现的结束符先记入 pending，遇到起始符时优先抵消它；
 * 没有被抵消的起始符数量就是 offset 处的嵌套深度。
 */
function nestedBlockStateBefore(
  text: string,
  offset: number,
  profile: BoundaryProfile,
): BlockCommentState | null {
  for (const [open, close] of profile.lexical.blockComments ?? []) {
    let before = offset;
    let pendingCloses = 0;
    let depth = 0;

    while (before > 0) {
      const closeAt = lastCodeDelimiter(text, close, before - 1, profile);
      const openAt = lastCodeDelimiter(text, open, before - 1, profile);
      if (closeAt < 0 && openAt < 0) {
        break;
      }
      if (closeAt > openAt) {
        pendingCloses += 1;
        before = closeAt;
      } else if (openAt >= 0) {
        if (pendingCloses > 0) {
          pendingCloses -= 1;
        } else {
          depth += 1;
        }
        before = openAt;
      }
    }

    if (depth > 0) {
      return { open, close, depth };
    }
  }
  return null;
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
  const nested = profile.lexical.blockCommentNesting === 'nested';
  while (index < lineText.length) {
    if (state.block) {
      if (nested) {
        const openAt = lineText.indexOf(state.block.open, index);
        const closeAt = lineText.indexOf(state.block.close, index);
        if (openAt < 0 && closeAt < 0) {
          return;
        }
        if (openAt >= 0 && (closeAt < 0 || openAt < closeAt)) {
          state.block.depth += 1;
          index = openAt + state.block.open.length;
          continue;
        }
        state.block.depth -= 1;
        index = closeAt + state.block.close.length;
        if (state.block.depth === 0) {
          state.block = null;
        }
        continue;
      }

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
      state.block = { open, close, depth: 1 };
      index += open.length;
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
type LineBreakVisitor = (line: number, lineStart: number) => boolean;

/** 从 offset（不含）起向回遍历代码字符；注释和字符串整体跳过。 */
function forEachCodeCharBackward(
  text: string,
  offset: number,
  profile: BoundaryProfile,
  visit: CodeCharVisitor,
  onLineBreak?: LineBreakVisitor,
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
    if (line > 1 && onLineBreak && onLineBreak(line, lineStart)) {
      return;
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

interface LineCodeEdges {
  first: string | null;
  last: string | null;
  lastTwo: string | null;
  lastWord: string | null;
}

function lineCodeEdges(
  text: string,
  line: number,
  profile: BoundaryProfile,
): LineCodeEdges | null {
  const lineStart = lineStartOffset(text, line);
  if (lineStart === null) {
    return null;
  }
  const lineEnd = lineContentEnd(text, lineStart);
  const lineText = text.slice(lineStart, lineEnd);
  const state: ScanState = {
    block: blockStateBefore(text, lineStart, profile),
  };
  let first: string | null = null;
  let last: string | null = null;
  let lastTwo: string | null = null;
  let lastOffset = -1;
  scanLineCode(lineText, 0, state, profile, (column, char) => {
    const absolute = lineStart + column;
    if (first === null) {
      first = char;
    }
    lastTwo =
      last !== null && absolute === lastOffset + 1 ? `${last}${char}` : null;
    last = char;
    lastOffset = absolute;
  });

  let lastWord: string | null = null;
  if (last && /[\p{ID_Continue}$]/u.test(last) && lastOffset >= 0) {
    let start = lastOffset;
    while (start > lineStart && /[\p{ID_Continue}$]/u.test(text[start - 1] ?? '')) {
      start -= 1;
    }
    lastWord = text.slice(start, lastOffset + 1);
  }
  return { first, last, lastTwo, lastWord };
}

function nextCodeCharAfterLine(
  text: string,
  line: number,
  profile: BoundaryProfile,
): string | null {
  for (let current = line + 1; ; current += 1) {
    const edges = lineCodeEdges(text, current, profile);
    if (!edges) {
      return null;
    }
    if (edges.first !== null) {
      return edges.first;
    }
  }
}

function firstCodeCharAtOrAfterLine(
  text: string,
  line: number,
  profile: BoundaryProfile,
): string | null {
  const edges = lineCodeEdges(text, line, profile);
  if (edges?.first) {
    return edges.first;
  }
  return nextCodeCharAfterLine(text, line, profile);
}

const PYTHON_BLOCK_KEYWORDS = new Set([
  'if', 'elif', 'else', 'for', 'while', 'try', 'except', 'finally',
  'with', 'def', 'class', 'match', 'case', 'async',
]);

interface LineBlockInfo {
  line: number;
  start: number;
  end: number;
  indent: number;
  firstCode: number | null;
  firstWord: string | null;
  lastChar: string | null;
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

function lineBlockInfo(
  text: string,
  line: number,
  profile: BoundaryProfile,
): LineBlockInfo | null {
  const start = lineStartOffset(text, line);
  if (start === null) {
    return null;
  }
  const end = lineContentEnd(text, start);
  const lineText = text.slice(start, end);
  const firstCode = firstCodeInLine(text, line, profile);
  if (firstCode === null) {
    return {
      line,
      start,
      end,
      indent: 0,
      firstCode: null,
      firstWord: null,
      lastChar: null,
    };
  }
  const edges = lineCodeEdges(text, line, profile);
  const firstWordMatch = text.slice(firstCode, end).match(/^[\p{ID_Start}_$][\p{ID_Continue}$]*/u);
  return {
    line,
    start,
    end,
    indent: indentationWidth(lineText.slice(0, firstCode - start)),
    firstCode,
    firstWord: firstWordMatch?.[0] ?? null,
    lastChar: edges?.last ?? null,
  };
}

function isPythonBlockHeader(
  text: string,
  line: number,
  profile: BoundaryProfile,
): boolean {
  const info = lineBlockInfo(text, line, profile);
  return Boolean(
    info &&
      info.lastChar === ':' &&
      info.firstWord &&
      PYTHON_BLOCK_KEYWORDS.has(info.firstWord),
  );
}

function findIndentBlockEnd(
  text: string,
  headerLine: number,
  profile: BoundaryProfile,
): number | null {
  const header = lineBlockInfo(text, headerLine, profile);
  if (!header || header.firstCode === null) {
    return null;
  }
  let lastBodyEnd: number | null = null;
  for (let line = headerLine + 1; ; line += 1) {
    const info = lineBlockInfo(text, line, profile);
    if (!info) {
      break;
    }
    if (info.firstCode === null) {
      continue;
    }
    if (info.indent <= header.indent) {
      break;
    }
    lastBodyEnd = info.end;
  }
  return lastBodyEnd ?? header.end;
}

/**
 * 换行处是否构成语句边界。
 *
 * - newline 不显著时不构成边界；
 * - 块注释内的换行不构成边界；
 * - 反斜杠续行不构成边界；
 * - Python/无分号插入的换行敏感语言直接结束；
 * - ASI 用有限的下一行/上一行连续判断；
 * - Go 用分号插入的末 token 规则。
 */
function isStatementLineBreak(
  text: string,
  previousLine: number,
  currentLine: number,
  profile: BoundaryProfile,
): boolean {
  const lexical = profile.lexical;
  if (lexical.newline !== 'significant') {
    return false;
  }
  const currentStart = lineStartOffset(text, currentLine);
  if (currentStart === null) {
    return false;
  }
  if (blockStateBefore(text, currentStart, profile)) {
    return false;
  }

  const previous = lineCodeEdges(text, previousLine, profile);
  if (!previous || !previous.last) {
    return false;
  }
  if (previous.last === '\\') {
    return false;
  }

  const insertion = lexical.semicolonInsertion ?? 'none';
  if (insertion === 'asi') {
    if (
      previous.lastWord &&
      ['return', 'break', 'continue', 'yield'].includes(previous.lastWord)
    ) {
      return true;
    }
    if (/[=+\-*/%&|^?:.,([{<>!~]/u.test(previous.last)) {
      return false;
    }
    const next = firstCodeCharAtOrAfterLine(text, currentLine, profile);
    if (next === null) {
      return true;
    }
    if (/[([.?:+\-*/%&|^<>!=,]/u.test(next)) {
      return false;
    }
    return true;
  }

  if (insertion === 'go') {
    if (
      previous.lastWord &&
      ['break', 'continue', 'fallthrough', 'return'].includes(previous.lastWord)
    ) {
      return true;
    }
    if (previous.lastWord && GO_KEYWORDS.has(previous.lastWord)) {
      return false;
    }
    if (previous.lastTwo === '++' || previous.lastTwo === '--') {
      return true;
    }
    if (/[\p{ID_Continue}$'"`)\]]/u.test(previous.last)) {
      return true;
    }
    if (previous.last === '}') {
      return true;
    }
    return false;
  }

  return true;
}

const GO_KEYWORDS = new Set([
  'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else',
  'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface',
  'map', 'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var',
]);

function findBlockCommentEnd(
  text: string,
  start: number,
  open: string,
  close: string,
  profile: BoundaryProfile,
): number {
  if (profile.lexical.blockCommentNesting !== 'nested') {
    const closeAt = text.indexOf(close, start + open.length);
    return closeAt < 0 ? text.length : closeAt + close.length;
  }

  let depth = 1;
  let index = start + open.length;
  while (index < text.length) {
    const nextOpen = text.indexOf(open, index);
    const nextClose = text.indexOf(close, index);
    if (nextOpen < 0 && nextClose < 0) {
      return text.length;
    }
    if (nextOpen >= 0 && (nextClose < 0 || nextOpen < nextClose)) {
      depth += 1;
      index = nextOpen + open.length;
      continue;
    }
    depth -= 1;
    index = nextClose + close.length;
    if (depth === 0) {
      return index;
    }
  }
  return text.length;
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
      index = findBlockCommentEnd(text, index, block[0], block[1], profile);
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

function findStatementStartWithoutSignificantNewlines(
  text: string,
  offset: number,
  profile: BoundaryProfile,
): number {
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
 * 从输入点向左找当前语句的起点。
 *
 * 换行不显著的句法走分号/块花括号边界；换行显著的句法把换行也作为边界。
 * 遇到未配对的圆/方括号时，之前看到的换行边界会被清除，因为它只是括号内部的边界。
 */
function findStatementStart(text: string, offset: number, profile: BoundaryProfile): number {
  if (profile.lexical.newline !== 'significant') {
    return findStatementStartWithoutSignificantNewlines(text, offset, profile);
  }

  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let start: number | null = null;
  const indentBlocks =
    profile.lexical.blockStyle === 'indent' ||
    profile.lexical.indentation === 'python';

  forEachCodeCharBackward(
    text,
    offset,
    profile,
    (position, char) => {
      if (char === ')') {
        paren += 1;
        return false;
      }
      if (char === ']') {
        bracket += 1;
        return false;
      }
      if (indentBlocks && char === '}') {
        brace += 1;
        return false;
      }
      if (char === '(') {
        if (paren > 0) {
          paren -= 1;
        } else {
          start = null;
        }
        return false;
      }
      if (char === '[') {
        if (bracket > 0) {
          bracket -= 1;
        } else {
          start = null;
        }
        return false;
      }
      if (indentBlocks && char === '{') {
        if (brace > 0) {
          brace -= 1;
        } else {
          start = null;
        }
        return false;
      }

      if (paren > 0 || bracket > 0 || (indentBlocks && brace > 0)) {
        return false;
      }

      if (
        char === ';' ||
        (!indentBlocks && (char === '{' || char === '}'))
      ) {
        if (start === null) {
          start = position + 1;
        }
      }
      return false;
    },
    (line, lineStart) => {
      if (
        start === null &&
        paren === 0 &&
        bracket === 0 &&
        (!indentBlocks || brace === 0) &&
        isStatementLineBreak(text, line - 1, line, profile)
      ) {
        start = lineStart;
      }
      return false;
    },
  );

  return skipTrivia(text, start ?? 0, profile);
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
 * - 换行显著的 profile 按换行/ASI/Go 分号规则结束，Python 式缩进块在块的 dedent 处结束；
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

    if (
      brace === 0 &&
      paren === 0 &&
      bracket === 0 &&
      profile.lexical.indentation === 'python' &&
      isPythonBlockHeader(text, line, profile)
    ) {
      const blockEnd = findIndentBlockEnd(text, line, profile);
      if (blockEnd !== null) {
        return blockEnd;
      }
    }

    // 换行敏感的布局/ASI：在语句可以结束的换行处结束，不继续吃下一行。
    if (
      brace === 0 &&
      paren === 0 &&
      bracket === 0 &&
      lastCode >= start &&
      isStatementLineBreak(text, line, line + 1, profile)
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

/** 找到一个完整语句，并返回同样长度的去注释文本，供语句级 tokenizer 使用。 */
export function readUnit(
  text: string,
  input: CodeLocation,
  profile: BoundaryProfile = DEFAULT_BOUNDARY_PROFILE,
): BoundaryUnit | null {
  const range = normalizeRange(text, input);
  if (!range) {
    return null;
  }
  const start = findStatementStart(text, range.start, profile);
  if (start >= text.length || start > range.start) {
    return null;
  }
  const end = findUnitEnd(text, start, profile);
  const cleaned = stripCommentsInRange(text, start, end, profile);
  return {
    range: rangeAt(input, text, start, end),
    source: text.slice(start, end),
    text: cleaned.text,
    removed: cleaned.removed.map(([commentStart, commentEnd]) =>
      rangeAt(input, text, commentStart, commentEnd),
    ),
    lexical: profile.lexical,
  };
}

// ---------------------------------------------------------------------------
// 所在块
// ---------------------------------------------------------------------------

function findIndentBlocks(
  text: string,
  input: CodeLocation,
  range: NormalizedRange,
  profile: BoundaryProfile,
): BlockSpan[] {
  const targetLine = offsetToPosition(text, range.start).line;
  const target = lineBlockInfo(text, targetLine, profile);
  if (!target || target.firstCode === null) {
    return [];
  }

  const blocks: BlockSpan[] = [];
  let currentIndent = target.indent;
  let fromLine = targetLine - 1;

  while (fromLine >= 1) {
    let headerLine: number | null = null;
    for (let line = fromLine; line >= 1; line -= 1) {
      const info = lineBlockInfo(text, line, profile);
      if (!info || info.firstCode === null) {
        continue;
      }
      if (info.indent < currentIndent) {
        if (isPythonBlockHeader(text, line, profile)) {
          headerLine = line;
        }
        break;
      }
    }
    if (headerLine === null) {
      break;
    }

    const header = lineBlockInfo(text, headerLine, profile)!;
    const end = findIndentBlockEnd(text, headerLine, profile) ?? header.end;
    blocks.push({
      range: rangeAt(input, text, header.start, end),
      open: offsetToPosition(text, header.firstCode!),
      close: offsetToPosition(text, end),
      complete: true,
    });
    currentIndent = header.indent;
    fromLine = headerLine - 1;
  }

  return blocks.reverse();
}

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

  if (profile.lexical.blockStyle === 'indent' || profile.lexical.indentation === 'python') {
    return findIndentBlocks(text, input, range, profile);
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

function stripCommentsInRange(
  text: string,
  start: number,
  end: number,
  profile: BoundaryProfile,
): { text: string; removed: Array<[number, number]> } {
  const removed: Array<[number, number]> = [];
  const state: ScanState = {
    block: blockStateBefore(text, start, profile),
  };
  const nested = profile.lexical.blockCommentNesting === 'nested';
  let commentStart: number | null = state.block ? start : null;
  let index = start;

  while (index < end) {
    if (state.block) {
      if (nested) {
        const openAtRaw = text.indexOf(state.block.open, index);
        const closeAtRaw = text.indexOf(state.block.close, index);
        const openAt = openAtRaw >= 0 && openAtRaw < end ? openAtRaw : -1;
        const closeAt = closeAtRaw >= 0 && closeAtRaw < end ? closeAtRaw : -1;
        if (openAt < 0 && closeAt < 0) {
          index = end;
          break;
        }
        if (openAt >= 0 && (closeAt < 0 || openAt < closeAt)) {
          state.block.depth += 1;
          index = openAt + state.block.open.length;
          continue;
        }
        state.block.depth -= 1;
        index = closeAt + state.block.close.length;
        if (state.block.depth === 0) {
          if (commentStart !== null) {
            removed.push([commentStart, index]);
            commentStart = null;
          }
          state.block = null;
        }
        continue;
      }

      const closeAt = text.indexOf(state.block.close, index);
      if (closeAt < 0 || closeAt >= end) {
        index = end;
        break;
      }
      const closeEnd = closeAt + state.block.close.length;
      if (commentStart !== null) {
        removed.push([commentStart, closeEnd]);
        commentStart = null;
      }
      state.block = null;
      index = closeEnd;
      continue;
    }

    const lineComment = profile.lexical.lineComments?.find(
      (prefix) => index + prefix.length <= end && text.startsWith(prefix, index),
    );
    if (lineComment) {
      const nextLine = text.indexOf('\n', index);
      const lineEnd = nextLine < 0 || nextLine > end ? end : nextLine;
      if (lineEnd > index) {
        removed.push([index, lineEnd]);
      }
      index = lineEnd;
      continue;
    }

    const block = profile.lexical.blockComments?.find(
      ([open]) => index + open.length <= end && text.startsWith(open, index),
    );
    if (block) {
      state.block = { open: block[0], close: block[1], depth: 1 };
      commentStart = index;
      index += block[0].length;
      continue;
    }

    const string = profile.lexical.strings?.find(
      (candidate) =>
        index + candidate.open.length <= end &&
        text.startsWith(candidate.open, index),
    );
    if (string) {
      const escape = string.escape !== false;
      let cursor = index + string.open.length;
      while (cursor < end) {
        if (text[cursor] === '\n' || text[cursor] === '\r') {
          break;
        }
        if (escape && text[cursor] === '\\') {
          if (
            text[cursor + 1] === '\n' ||
            text[cursor + 1] === '\r'
          ) {
            cursor += 1;
            break;
          }
          cursor += 2;
          continue;
        }
        if (text.startsWith(string.close, cursor)) {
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

  if (commentStart !== null) {
    removed.push([commentStart, end]);
  }

  const source = text.slice(start, end);
  const chars = source.split('');
  for (const [commentStartOffset, commentEndOffset] of removed) {
    const from = Math.max(start, commentStartOffset) - start;
    const to = Math.min(end, commentEndOffset) - start;
    for (let cursor = from; cursor < to; cursor += 1) {
      const char = chars[cursor];
      if (char !== '\n' && char !== '\r') {
        chars[cursor] = ' ';
      }
    }
  }

  return { text: chars.join(''), removed };
}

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
 * 只按词法状态跳过字符串整体，不解析字符串内容；块注释可以跨行，
 * 嵌套块注释按 profile 的嵌套设置处理。如果本行整行都落在块注释内，返回的 text 为空。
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
  const nested = profile.lexical.blockCommentNesting === 'nested';
  const lineText = line.value;
  let commentStart: number | null = state.block ? 0 : null;
  let index = 0;

  while (index < lineText.length) {
    if (state.block) {
      if (nested) {
        const openAt = lineText.indexOf(state.block.open, index);
        const closeAt = lineText.indexOf(state.block.close, index);
        if (openAt < 0 && closeAt < 0) {
          index = lineText.length;
          break;
        }
        if (openAt >= 0 && (closeAt < 0 || openAt < closeAt)) {
          state.block.depth += 1;
          index = openAt + state.block.open.length;
          continue;
        }
        state.block.depth -= 1;
        index = closeAt + state.block.close.length;
        if (state.block.depth === 0) {
          if (commentStart !== null) {
            removed.push([commentStart, index]);
            commentStart = null;
          }
          state.block = null;
        }
        continue;
      }

      const closeAt = lineText.indexOf(state.block.close, index);
      if (closeAt < 0) {
        index = lineText.length;
        break;
      }
      const end = closeAt + state.block.close.length;
      if (commentStart !== null) {
        removed.push([commentStart, end]);
        commentStart = null;
      }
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
      state.block = { open, close, depth: 1 };
      commentStart = index;
      index += open.length;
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

  if (commentStart !== null) {
    removed.push([commentStart, lineText.length]);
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

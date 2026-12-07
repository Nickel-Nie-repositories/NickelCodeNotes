import type { UnitBoundary, UnitFinder } from './types';

export interface UnitFindOptions {
  /** 参与配对的括号 */
  brackets?: ReadonlyArray<readonly [string, string]>;
  lineComments?: readonly string[];
  blockComments?: readonly (readonly [string, string])[];
  strings?: readonly { open: string; close: string; escape?: boolean }[];
  /** 行尾是这些字符时视为"续行" */
  continuationEndings?: readonly string[];
  /** 最多向后看多少行，超过就当未闭合 */
  maxLines?: number;
}

const DEFAULTS: Required<Omit<UnitFindOptions, 'maxLines'>> & { maxLines: number } = {
  brackets: [
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
  ],
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: true },
    { open: '`', close: '`', escape: true },
  ],
  continuationEndings: ['\\', ',', '.', '=', '+', '-', '*', '/', '&&', '||', '??', '?', ':', '=>'],
  maxLines: 60,
};

/**
 * 通用"找闭合"：
 * 从 startLine 开始向下扫，维护括号深度、块注释状态、跨行字符串状态，
 * 直到深度归零且当前行不是续行。
 *
 * 注意：这是**待用工具**，单行分析不会调用它。
 * 目前只向后扫（够覆盖"参数换行"）；游标在表达式中间时的向前回溯留给后续版本。
 */
export function findUnitBoundary(
  documentText: string,
  startLine: number,
  options: UnitFindOptions = {},
): UnitBoundary | null {
  const lines = documentText.split(/\r?\n/);
  if (startLine < 0 || startLine >= lines.length) {
    return null;
  }

  const brackets = options.brackets ?? DEFAULTS.brackets;
  const lineComments = options.lineComments ?? DEFAULTS.lineComments;
  const blockComments = options.blockComments ?? DEFAULTS.blockComments;
  const strings = options.strings ?? DEFAULTS.strings;
  const continuationEndings = options.continuationEndings ?? DEFAULTS.continuationEndings;
  const maxLines = options.maxLines ?? DEFAULTS.maxLines;

  const openers = new Map<string, string>(); // open → close
  const closers = new Set<string>();
  for (const [open, close] of brackets) {
    openers.set(open, close);
    closers.add(close);
  }

  let depth = 0;
  let blockCommentEnd: string | null = null;
  let multiLineString: { close: string; escape: boolean } | null = null;

  const lastLine = Math.min(lines.length - 1, startLine + maxLines);

  for (let lineIndex = startLine; lineIndex <= lastLine; lineIndex += 1) {
    const line = lines[lineIndex] ?? '';
    let index = 0;
    let lineHasCode = false;

    while (index < line.length) {
      const rest = line.slice(index);

      // 跨行字符串优先
      if (multiLineString) {
        const string = multiLineString;
        let closed = false;
        while (index < line.length) {
          if (string.escape && line[index] === '\\') {
            index += 2;
            continue;
          }
          if (line.startsWith(string.close, index)) {
            index += string.close.length;
            multiLineString = null;
            closed = true;
            break;
          }
          index += 1;
        }
        if (!closed) {
          lineHasCode = true;
          break;
        }
        continue;
      }

      // 跨行块注释优先
      if (blockCommentEnd) {
        const closeAt = line.indexOf(blockCommentEnd, index);
        if (closeAt < 0) {
          index = line.length;
          break;
        }
        index = closeAt + blockCommentEnd.length;
        blockCommentEnd = null;
        continue;
      }

      if (/\s/u.test(line[index] ?? '')) {
        index += 1;
        continue;
      }

      const lineComment = lineComments.find((prefix) => rest.startsWith(prefix));
      if (lineComment) {
        break;
      }

      const blockComment = blockComments.find(([open]) => rest.startsWith(open));
      if (blockComment) {
        const [open, close] = blockComment;
        const closeAt = line.indexOf(close, index + open.length);
        if (closeAt < 0) {
          blockCommentEnd = close;
          index = line.length;
          lineHasCode = true;
          break;
        }
        index = closeAt + close.length;
        continue;
      }

      const stringStart = strings.find((string) => rest.startsWith(string.open));
      if (stringStart) {
        const escape = stringStart.escape !== false;
        let cursor = index + stringStart.open.length;
        let closed = false;
        while (cursor < line.length) {
          if (escape && line[cursor] === '\\') {
            cursor += 2;
            continue;
          }
          if (line.startsWith(stringStart.close, cursor)) {
            cursor += stringStart.close.length;
            closed = true;
            break;
          }
          cursor += 1;
        }
        lineHasCode = true;
        if (!closed) {
          multiLineString = { close: stringStart.close, escape };
          index = line.length;
          break;
        }
        index = cursor;
        continue;
      }

      const char = line[index] ?? '';
      if (openers.has(char)) {
        depth += 1;
        lineHasCode = true;
        index += 1;
        continue;
      }
      if (closers.has(char)) {
        depth = Math.max(0, depth - 1);
        lineHasCode = true;
        index += 1;
        continue;
      }

      index += 1;
    }

    const continues =
      continuationEndings.some((ending) => line.trimEnd().endsWith(ending)) ||
      Boolean(blockCommentEnd) ||
      Boolean(multiLineString);

    if (depth === 0 && !continues) {
      return { startLine, endLine: lineIndex, incomplete: false };
    }

    if (lineIndex === lastLine) {
      return { startLine, endLine: lineIndex, incomplete: true };
    }

    // 空行且深度为 0：视为语句结束（避免无限向下吃文件）
    if (!lineHasCode && depth === 0) {
      return { startLine, endLine: Math.max(startLine, lineIndex - 1), incomplete: false };
    }
  }

  return { startLine, endLine: lastLine, incomplete: true };
}

export const defaultUnitFinder: UnitFinder = (documentText, line) => findUnitBoundary(documentText, line);

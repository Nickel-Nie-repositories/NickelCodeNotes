import type { CodeLocation, FeatureHandlerContext } from '../features';

/**
 * 语句级功能：从当前位置往下找第一个分号，再跳到分号后的第一条语句。
 *
 * 只做轻量文本扫描，不依赖语言解析；C/C++ 共用。
 * 输入位置是 1-based，输出也是 1-based。
 */
export async function expandNextStatement(
  context: FeatureHandlerContext,
): Promise<CodeLocation[]> {
  const location = context.location;
  const text = context.text;
  if (!location || !text) {
    return [];
  }

  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const offset = offsetAt(normalized, location.line, location.column);
  const semicolon = findSemicolon(normalized, offset);
  if (semicolon < 0) {
    return [];
  }

  let index = skipTrivia(normalized, semicolon + 1);
  // 跳过语句块收尾，继续找块后的第一条语句
  while (index < normalized.length && normalized[index] === '}') {
    index = skipTrivia(normalized, index + 1);
  }
  if (index >= normalized.length) {
    return [];
  }

  const at = positionAt(normalized, index);
  return [
    {
      path: location.path,
      line: at.line,
      column: at.column,
      language: context.languageId,
    },
  ];
}

function offsetAt(text: string, line: number, column: number): number {
  let offset = 0;
  let currentLine = 1;
  while (currentLine < line && offset < text.length) {
    const next = text.indexOf('\n', offset);
    if (next < 0) {
      return text.length;
    }
    offset = next + 1;
    currentLine += 1;
  }
  return Math.min(text.length, offset + Math.max(0, column - 1));
}

function positionAt(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let index = 0; index < offset; index += 1) {
    if (text[index] === '\n') {
      line += 1;
      lineStart = index + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

/** 从 offset 开始找语句结束分号；跳过字符串、字符、注释和预处理行 */
function findSemicolon(text: string, start: number): number {
  let index = start;
  let inLineComment = false;
  let inBlockComment = false;
  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1];

    if (inLineComment) {
      if (char === '\n') {
        inLineComment = false;
      }
      index += 1;
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        index += 2;
      } else {
        index += 1;
      }
      continue;
    }
    if (char === '/' && next === '/') {
      inLineComment = true;
      index += 2;
      continue;
    }
    if (char === '/' && next === '*') {
      inBlockComment = true;
      index += 2;
      continue;
    }
    if (char === '"' || char === "'") {
      index = skipQuoted(text, index, char);
      continue;
    }
    if (char === ';') {
      return index;
    }
    index += 1;
  }
  return -1;
}

function skipQuoted(text: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < text.length) {
    if (text[index] === '\\') {
      index += 2;
      continue;
    }
    if (text[index] === quote) {
      return index + 1;
    }
    index += 1;
  }
  return index;
}

function skipTrivia(text: string, start: number): number {
  let index = start;
  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '/' && next === '/') {
      const end = text.indexOf('\n', index + 2);
      index = end < 0 ? text.length : end + 1;
      continue;
    }
    if (char === '/' && next === '*') {
      const end = text.indexOf('*/', index + 2);
      index = end < 0 ? text.length : end + 2;
      continue;
    }
    // 预处理指令不是语句，整行跳过
    if (char === '#') {
      const end = text.indexOf('\n', index + 1);
      index = end < 0 ? text.length : end + 1;
      continue;
    }
    break;
  }
  return index;
}

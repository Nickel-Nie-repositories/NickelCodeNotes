import type { AnalyzedLineRef, AnalyzeOptions, Token, TokenKind } from './types';

/** 是否排除声明（统一的选项语义，语言可以调用） */
export function filterDeclarations(
  refs: AnalyzedLineRef[],
  options: AnalyzeOptions = {},
): AnalyzedLineRef[] {
  if (options.includeDeclarations !== false) {
    return refs;
  }
  return refs.filter((ref) => ref.refType !== 'declaration' && ref.refType !== 'definition');
}

/** 统一收敛：排序、去重、置信度夹紧（引擎也会调一次，语言可提前用） */
export function normalizeRefs(refs: AnalyzedLineRef[]): AnalyzedLineRef[] {
  const seen = new Set<string>();
  const normalized: AnalyzedLineRef[] = [];

  for (const ref of refs) {
    if (!ref.name || ref.end <= ref.start) {
      continue;
    }
    const key = `${ref.start}:${ref.end}:${ref.name}:${ref.refType}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push({
      ...ref,
      confidence: Math.max(0, Math.min(1, ref.confidence)),
      kind: ref.kind || 'unknown',
    });
  }

  return normalized.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * 判断一行是否"不完整"：括号没配平、字符串/块注释没有在本行闭合。
 * 这是给语言调用的通用工具；语言也可以按自己的语法自己判断。
 */
export function lineIsIncomplete(tokens: Token[]): boolean {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers = new Set(Object.values(pairs));
  const stack: string[] = [];
  let incomplete = false;

  for (const token of tokens) {
    if (token.kind === 'punctuation' || token.kind === 'operator') {
      if (pairs[token.value]) {
        stack.push(pairs[token.value]);
        continue;
      }
      if (closers.has(token.value)) {
        const expected = stack.pop();
        if (expected !== token.value) {
          incomplete = true;
        }
        continue;
      }
      continue;
    }

    if (token.kind === 'string') {
      const value = token.value;
      const open = value[0] ?? '';
      const close = value[value.length - 1] ?? '';
      if (value.length < 2 || open !== close) {
        incomplete = true;
      }
      continue;
    }

    if (token.kind === 'comment' && token.value.startsWith('/*') && !token.value.endsWith('*/')) {
      incomplete = true;
    }
  }

  return incomplete || stack.length > 0;
}

/**
 * 通用兜底：只识别"标识符后紧跟 ("的调用、以及 new 构造。
 * 有专用解析器的语言可以不用它。
 */
export function classifyGenericCalls(tokens: Token[]): AnalyzedLineRef[] {
  const refs: AnalyzedLineRef[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token || token.kind !== 'identifier') {
      continue;
    }

    const previous = tokens[index - 1];
    const next = tokens[index + 1];

    if (next?.kind === 'punctuation' && next.value === '(') {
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

/** 期望的 token：字符串表示精确值，也可以按 kind / 多个值描述 */
export type TokenExpectation = string | { kind?: TokenKind | TokenKind[]; value?: string | string[] };

/** token 是否匹配期望（token 为空时返回 false） */
export function tokenMatches(token: Token | undefined, expected: TokenExpectation): boolean {
  if (!token) {
    return false;
  }
  if (typeof expected === 'string') {
    return token.value === expected;
  }
  if (expected.kind) {
    const kinds = Array.isArray(expected.kind) ? expected.kind : [expected.kind];
    if (!kinds.includes(token.kind)) {
      return false;
    }
  }
  if (expected.value) {
    const values = Array.isArray(expected.value) ? expected.value : [expected.value];
    if (!values.includes(token.value)) {
      return false;
    }
  }
  return true;
}

/** 取前一个 token（越界返回 undefined） */
export function prevToken(tokens: Token[], index: number, distance = 1): Token | undefined {
  return tokens[index - distance];
}

/** 取后一个 token（越界返回 undefined） */
export function nextToken(tokens: Token[], index: number, distance = 1): Token | undefined {
  return tokens[index + distance];
}

/** 前一个 token 是否匹配（等价于 tokenMatches(prevToken(...))） */
export function prevMatches(tokens: Token[], index: number, expected: TokenExpectation, distance = 1): boolean {
  return tokenMatches(prevToken(tokens, index, distance), expected);
}

/** 后一个 token 是否匹配 */
export function nextMatches(tokens: Token[], index: number, expected: TokenExpectation, distance = 1): boolean {
  return tokenMatches(nextToken(tokens, index, distance), expected);
}

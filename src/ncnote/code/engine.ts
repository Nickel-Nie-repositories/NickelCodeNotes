import type {
  AnalyzedLineRef,
  AnalyzeOptions,
  LanguageAdapter,
  LineAnalysis,
  LineContext,
  Token,
  UnitBoundary,
} from './types';
import { getLanguageAdapter } from './languages';
import { tokenizeLine } from './tokenize';
import { findUnitBoundary } from './unit';

/**
 * 单行代码分析入口（完整版）：返回 refs + 这一行是否"不完整"。
 *
 * 不完整是正常情况：`if (`、`function f() {`、`class A {` 天然不闭合，
 * 我们仍然能得出"这是声明/过程开头"的结论，只是标记一下给调用方参考。
 */
export function analyzeLineWithMeta(
  text: string,
  languageId: string,
  options: AnalyzeOptions = {},
): LineAnalysis {
  const adapter = getLanguageAdapter(languageId);
  if (!adapter) {
    return { refs: [], incomplete: false };
  }

  const tokens = adapter.tokenize
    ? adapter.tokenize(text, languageId)
    : tokenizeLine(text, { keywords: adapter.keywords, softKeywords: adapter.softKeywords });

  const context: LineContext = { line: text, languageId, tokens };
  const refs = adapter.classifyLine?.(tokens, context) ?? genericClassify(tokens);

  const filtered =
    options.includeDeclarations === false
      ? refs.filter((ref) => ref.refType !== 'declaration' && ref.refType !== 'definition')
      : refs;

  return { refs: normalizeRefs(filtered), incomplete: lineIsIncomplete(tokens) };
}

/** 兼容旧调用：只要 refs */
export function analyzeLine(
  text: string,
  languageId: string,
  options: AnalyzeOptions = {},
): AnalyzedLineRef[] {
  return analyzeLineWithMeta(text, languageId, options).refs;
}

/**
 * 判断一行是否"不完整"：括号没配平、字符串/块注释没有在本行闭合。
 * 不完整不影响分析结果，只是给调用方一个标记。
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

    if (token.kind === 'comment') {
      if (valueLooksLikeUnclosedBlockComment(token.value)) {
        incomplete = true;
      }
    }
  }

  return incomplete || stack.length > 0;
}

function valueLooksLikeUnclosedBlockComment(value: string): boolean {
  if (!value.startsWith('/*')) {
    return false;
  }
  return !value.endsWith('*/');
}

/**
 * 通用规则：只做最保守的识别（调用 / new），作为没有专用解析器时的兜底。
 * 后续可以逐步加"赋值、类型位置、导入"等通用状态。
 */
export function genericClassify(tokens: Token[]): AnalyzedLineRef[] {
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

/** 统一收敛：排序、去重、置信度夹紧 */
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
 * 「找闭合」：语言覆盖优先，否则用通用括号算法。
 * 这是一个待用工具，单行分析不会调用它。
 */
export function resolveUnit(
  documentText: string,
  line: number,
  languageId: string,
): UnitBoundary | null {
  const adapter = getLanguageAdapter(languageId);
  if (!adapter) {
    return findUnitBoundary(documentText, line);
  }
  return (adapter.findUnit ?? findUnitBoundary)(documentText, line);
}

/** 判断一行能交给哪个语言适配器（供调用方决定是否分析） */
export function supportsLanguage(languageId: string): boolean {
  return Boolean(getLanguageAdapter(languageId));
}

export type { LanguageAdapter };

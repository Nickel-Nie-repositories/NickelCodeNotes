import type {
  AnalyzedLineRef,
  LanguageAdapter,
  LanguageLineContext,
  LineAnalysis,
  Token,
} from '../types';
import { CSTYLE_LEX, tokenizeLine } from '../tokenize';
import { lineIsIncomplete } from '../utils';
import { expandNextStatement } from '../boundary';
import { TS_FEATURES } from './typescript.features';

export { TS_OPERATOR_TABLE, parseTypeScriptExpression, typeScriptExpressionPattern } from './ts.expression';
export { parseTypeScriptType, tryParseTypeScriptTypeArguments } from './ts.types';

/**
 * TypeScript 的语言入口。
 *
 * 硬编码的声明/预处理规则已删除；当前只做词法和不完整判断，
 * refs 由后续规则/解析逐步填回。
 */

const KEYWORDS = [
  'abstract', 'any', 'as', 'asserts', 'async', 'await', 'break', 'case', 'catch',
  'class', 'const', 'continue', 'debugger', 'declare', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function',
  'get', 'if', 'implements', 'import', 'in', 'infer', 'instanceof', 'interface',
  'is', 'keyof', 'let', 'module', 'namespace', 'new', 'null', 'of', 'private',
  'protected', 'public', 'readonly', 'return', 'set', 'static', 'super', 'switch',
  'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'unique',
  'unknown', 'var', 'void', 'while', 'with', 'yield',
];

const SOFT_KEYWORDS = ['as', 'from', 'of', 'get', 'set', 'is', 'keyof', 'infer', 'asserts'];

export async function analyzeTypeScriptLine(
  line: string,
  _context: LanguageLineContext,
): Promise<LineAnalysis> {
  const tokens: Token[] = tokenizeLine(line, {
    ...CSTYLE_LEX,
    keywords: KEYWORDS,
    softKeywords: SOFT_KEYWORDS,
  });
  return {
    refs: [] as AnalyzedLineRef[],
    incomplete: lineIsIncomplete(tokens),
  };
}

export const typescriptAdapter: LanguageAdapter = {
  languageIds: ['typescript'],
  analyzeLine: (line, context) => analyzeTypeScriptLine(line, context),
  features: TS_FEATURES,
  featureHandlers: {
    expandNext: expandNextStatement,
  },
};

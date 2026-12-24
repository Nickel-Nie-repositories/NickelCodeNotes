import type {
  AnalyzedLineRef,
  LanguageAdapter,
  LanguageLineContext,
  LineAnalysis,
  Token,
} from '../types';
import { tokenizeLine } from '../tokenize';
import { lineIsIncomplete } from '../utils';
import { expandNextStatement } from '../boundary';
import { TS_LEX } from './typescript.lex';
import { TS_FEATURES } from './typescript.features';

export { TS_OPERATOR_TABLE, parseTypeScriptExpression, typeScriptExpressionPattern } from './ts.expression';
export { parseTypeScriptType, tryParseTypeScriptTypeArguments } from './ts.types';

/**
 * TypeScript 的语言入口。
 *
 * 硬编码的声明/预处理规则已删除；当前只做词法和不完整判断，
 * refs 由后续规则/解析逐步填回。
 */

export async function analyzeTypeScriptLine(
  line: string,
  context: LanguageLineContext,
): Promise<LineAnalysis> {
  const tokens: Token[] = tokenizeLine(line, TS_LEX, {
    path: context.documentKey ?? '',
    line: context.line + 1,
    column: 1,
    language: 'typescript',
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

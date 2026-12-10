import type { AnalyzedLineRef, AnalyzeOptions, LanguageAdapter, LineAnalysis, Token } from '../types';
import { tokenizeLine } from '../tokenize';
import { lineIsIncomplete } from '../utils';
import { C_LEX, C_KEYWORDS } from './c.lex';
import { analyzeCLineWithSemantics } from './c.semantic';

/**
 * C（过程式）的语言入口。
 *
 * analyzeLine：同步、纯词法/不完整判断；
 * analyzeLineAsync：完整流程（语义 → L2 → L3），由 semantic.ts 通过入口表调用。
 */

export { C_LEX, C_KEYWORDS } from './c.lex';

export function analyzeCLine(line: string, _options: AnalyzeOptions = {}): LineAnalysis {
  const tokens: Token[] = tokenizeLine(line, { ...C_LEX, keywords: C_KEYWORDS });
  return {
    refs: [] as AnalyzedLineRef[],
    incomplete: lineIsIncomplete(tokens),
  };
}

export const cAdapter: LanguageAdapter = {
  languageIds: ['c'],
  analyzeLine: (line, options) => analyzeCLine(line, options),
  analyzeLineAsync: (line, context) => analyzeCLineWithSemantics(line, context),
};

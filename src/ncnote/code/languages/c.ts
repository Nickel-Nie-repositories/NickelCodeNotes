import type { AnalyzedLineRef, AnalyzeOptions, LanguageAdapter, LineAnalysis, Token } from '../types';
import { tokenizeLine } from '../tokenize';
import type { TokenizeOptions } from '../tokenize';
import { lineIsIncomplete } from '../utils';

/**
 * C（过程式）的语言入口。
 *
 * 硬编码的声明 / typedef / 预处理规则已删除；当前只做词法和不完整判断，
 * refs 由 L2/L3 规则逐步填回（暂空）。
 */

const C_KEYWORDS = [
  '_Bool', '_Complex', '_Imaginary', 'auto', 'break', 'case', 'char', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float',
  'for', 'goto', 'if', 'inline', 'int', 'long', 'register', 'restrict',
  'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch',
  'typedef', 'union', 'unsigned', 'void', 'volatile', 'while',
];

const C_LEX: TokenizeOptions = {
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: false },
  ],
};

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
};

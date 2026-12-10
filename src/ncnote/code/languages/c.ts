import type { LanguageAdapter } from '../types';
import { C_LEX, C_KEYWORDS } from './c.lex';
import { C_FEATURES } from './c.features';
import { analyzeCLine } from './c.analyze';
import { expandNextStatement } from './statement';

/**
 * C（过程式）的语言入口。
 *
 * analyzeLine 是唯一入口：全量递归下降（预处理 / 表达式 / 声明）。
 * 没有 L2 规则表，也没有额外的 analyzeLineAsync。
 */

export { C_LEX, C_KEYWORDS } from './c.lex';

export const cAdapter: LanguageAdapter = {
  languageIds: ['c'],
  analyzeLine: (line, context) => analyzeCLine(line, context),
  features: C_FEATURES,
  featureHandlers: {
    'c.statement.expandNext': expandNextStatement,
  },
};

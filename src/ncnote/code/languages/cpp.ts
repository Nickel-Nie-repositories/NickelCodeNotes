import type { LanguageAdapter } from '../types';
import { CPP_LEX, CPP_KEYWORDS } from './cpp.lex';
import { CPP_FEATURES } from './cpp.features';
import { analyzeCppLine } from './cpp.analyze';
import { expandNextStatement } from './statement';

/** C++ 语言入口：当前是 C++ 的第一版（容器/命名空间/枚举/using + C 声明/表达式） */
export { CPP_LEX, CPP_KEYWORDS } from './cpp.lex';

export const cppAdapter: LanguageAdapter = {
  languageIds: ['cpp'],
  analyzeLine: (line, context) => analyzeCppLine(line, context),
  features: CPP_FEATURES,
  featureHandlers: {
    'cpp.statement.expandNext': expandNextStatement,
  },
};

import { CSTYLE_LEX, type TokenizeOptions } from '../tokenize';

/** TypeScript 关键字表（含上下文关键字，软关键字另行排除） */
export const TS_KEYWORDS = [
  'abstract', 'any', 'as', 'asserts', 'async', 'await', 'break', 'case', 'catch',
  'class', 'const', 'continue', 'debugger', 'declare', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function',
  'get', 'if', 'implements', 'import', 'in', 'infer', 'instanceof', 'interface',
  'is', 'keyof', 'let', 'module', 'namespace', 'new', 'null', 'of', 'private',
  'protected', 'public', 'readonly', 'return', 'set', 'static', 'super', 'switch',
  'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'unique',
  'unknown', 'var', 'void', 'while', 'with', 'yield',
];

export const TS_SOFT_KEYWORDS = [
  'as', 'from', 'of', 'get', 'set', 'is', 'keyof', 'infer', 'asserts',
];

export const TS_LEX: TokenizeOptions = {
  ...CSTYLE_LEX,
  keywords: TS_KEYWORDS,
  softKeywords: TS_SOFT_KEYWORDS,
};

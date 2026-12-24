import type { TokenizeOptions } from '../tokenize';

/** C 的关键字表（C11） */
export const C_KEYWORDS = [
  '_Alignas', '_Alignof', '_Atomic', '_Bool', '_Complex', '_Generic', '_Imaginary',
  '_Noreturn', '_Static_assert', '_Thread_local', 'auto', 'break', 'case', 'char',
  'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float',
  'for', 'goto', 'if', 'inline', 'int', 'long', 'register', 'restrict', 'return',
  'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union',
  'unsigned', 'void', 'volatile', 'while',
];

/** C 的词法：//、块注释、双引号字符串、单引号字符 */
export const C_LEX: TokenizeOptions = {
  keywords: C_KEYWORDS,
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: false },
  ],
  blockCommentNesting: 'flat',
  blockStyle: 'brace',
  indentation: 'none',
  newline: 'insignificant',
  semicolonInsertion: 'none',
};

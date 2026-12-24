import { C_KEYWORDS, C_LEX } from './c.lex';
import type { TokenizeOptions } from '../tokenize';

/** C++ 关键字：C 关键字 + C++ 关键字（不追求标准全集，先覆盖常见语法） */
export const CPP_KEYWORDS = [
  ...C_KEYWORDS,
  'alignas', 'alignof', 'and', 'and_eq', 'asm', 'bitand', 'bitor', 'bool', 'catch',
  'char8_t', 'char16_t', 'char32_t', 'class', 'co_await', 'co_return', 'co_yield',
  'compl', 'concept', 'consteval', 'constexpr', 'constinit', 'const_cast',
  'decltype', 'delete', 'dynamic_cast', 'explicit', 'export', 'false', 'friend',
  'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq', 'nullptr', 'operator',
  'or', 'or_eq', 'private', 'protected', 'public', 'reinterpret_cast', 'requires',
  'static_assert', 'static_cast', 'template', 'this', 'thread_local', 'throw',
  'true', 'try', 'typeid', 'typename', 'using', 'virtual', 'wchar_t', 'xor', 'xor_eq',
];

/** C++ 词法：沿用 C 的注释/字符串规则；raw string 等后续扩展 */
export const CPP_LEX: TokenizeOptions = {
  ...C_LEX,
  keywords: CPP_KEYWORDS,
};

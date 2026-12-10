/**
 * 全局唯一的「符号类型 / 引用类型」词汇表。
 *
 * 设计约定：
 * - 存储和序列化永远是字符串；
 * - 表里列出的是"规范值"（UI 有默认图标/中文名），语言特有的概念直接
 *   用字符串存进来即可，由展示层做 fallback；
 * - 不建"各语言扩展表"：类型是词汇，不是行为。
 */

/** 符号类型（参考 LSP SymbolKind，额外允许语言特有值） */
export const SYMBOL_KINDS = [
  'file',
  'module',
  'namespace',
  'package',
  'class',
  'interface',
  'typeAlias',
  'struct',
  'trait',
  'enum',
  'enumMember',
  'function',
  'method',
  'constructor',
  'destructor',
  'property',
  'field',
  'variable',
  'constant',
  'typeParameter',
  'operator',
  'event',
  'decorator',
  'macro',
  'unknown',
] as const;

/** 规范符号类型；也接受任意语言特有字符串 */
export type SymbolKind = (typeof SYMBOL_KINDS)[number] | (string & {});

/** 引用类型（我们自己定义的小词表，不照搬 LSP） */
export const REF_KINDS = [
  'declaration',
  'definition',
  'call',
  'construct',
  'type',
  'extends',
  'implements',
  'read',
  // 作为成员访问的容器/接收者被访问（s.value 里的 s），不是成员本身的操作
  'access',
  'argument',
  'operand',
  'write',
  'import',
  'export',
  'decorator',
  'doc',
  'other',
] as const;

/** 规范引用类型；也接受语言特有字符串 */
export type RefKind = (typeof REF_KINDS)[number] | (string & {});

const SYMBOL_KIND_SET: ReadonlySet<string> = new Set<string>(SYMBOL_KINDS);
const REF_KIND_SET: ReadonlySet<string> = new Set<string>(REF_KINDS);

export function isKnownSymbolKind(value: string): boolean {
  return SYMBOL_KIND_SET.has(value);
}

export function isKnownRefKind(value: string): boolean {
  return REF_KIND_SET.has(value);
}

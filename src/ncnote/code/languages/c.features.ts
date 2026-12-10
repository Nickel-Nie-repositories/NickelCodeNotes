import type { LanguageFeature } from '../features';
import type { SymbolKind } from '../kinds';

/** 查找引用/内部引用目前只挂函数类符号 */
const REFERENCE_KINDS: SymbolKind[] = [
  'function',
  'method',
  'constructor',
  'destructor',
  'operator',
];

const TRACE_KINDS: SymbolKind[] = [
  'variable',
  'constant',
  'field',
  'property',
  'parameter',
];

/** C 暴露给外部的功能表；只描述，不实现 */
export const C_FEATURES: LanguageFeature[] = [
  {
    id: 'c.references.expand',
    label: '展开引用',
    menuLabel: '展开${kind} ${name} 引用',
    appliesTo: REFERENCE_KINDS,
  },
  {
    id: 'c.references.internal',
    label: '展开内部引用',
    menuLabel: '展开${kind} ${name} 内部引用',
    appliesTo: ['function', 'method', 'constructor', 'destructor', 'operator'],
  },
  {
    id: 'c.variable.tracePrevious',
    label: '追溯变量',
    menuLabel: '追溯${kind} ${name}',
    appliesTo: TRACE_KINDS,
  },
  {
    id: 'c.variable.traceNext',
    label: '跟踪变量',
    menuLabel: '跟踪${kind} ${name}',
    appliesTo: TRACE_KINDS,
  },
  {
    id: 'c.statement.expandNext',
    label: '展开下一步骤',
    menuLabel: '展开下一步骤',
    appliesTo: [],
  },
];

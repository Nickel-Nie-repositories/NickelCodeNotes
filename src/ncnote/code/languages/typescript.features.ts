import type { LanguageFeature } from '../features';
import type { SymbolKind } from '../kinds';

const REFERENCE_KINDS: SymbolKind[] = [
  'function',
  'method',
  'constructor',
];

const TRACE_KINDS: SymbolKind[] = [
  'variable',
  'constant',
  'field',
  'property',
  'parameter',
];

/** TypeScript 暴露给外部的功能表（语句级功能暂不实现） */
export const TS_FEATURES: LanguageFeature[] = [
  {
    id: 'ts.references.expand',
    label: '展开引用',
    menuLabel: '展开${kind} ${name} 引用',
    appliesTo: REFERENCE_KINDS,
  },
  {
    id: 'ts.references.internal',
    label: '展开内部引用',
    menuLabel: '展开${kind} ${name} 内部引用',
    appliesTo: ['function', 'method', 'constructor'],
  },
  {
    id: 'ts.variable.tracePrevious',
    label: '追溯变量',
    menuLabel: '追溯${kind} ${name}',
    appliesTo: TRACE_KINDS,
  },
  {
    id: 'ts.variable.traceNext',
    label: '跟踪变量',
    menuLabel: '跟踪${kind} ${name}',
    appliesTo: TRACE_KINDS,
  },
  {
    id: 'ts.statement.expandNext',
    label: '展开下一步骤',
    menuLabel: '展开下一步骤',
    appliesTo: [],
  },
];

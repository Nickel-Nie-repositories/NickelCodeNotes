import type { LanguageFeature } from '../features';
import type { SymbolKind } from '../kinds';

const FUNCTION_KINDS: SymbolKind[] = [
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

/** C++ 语言层能力；不含菜单文案 */
export const CPP_FEATURES: LanguageFeature[] = [
  { id: 'references', appliesTo: FUNCTION_KINDS },
  { id: 'internalReferences', appliesTo: FUNCTION_KINDS },
  { id: 'tracePrevious', appliesTo: TRACE_KINDS },
  { id: 'traceNext', appliesTo: TRACE_KINDS },
  { id: 'expandNext', appliesTo: [] },
];

import type { LanguageFeature } from '../features';

/** TypeScript 的功能表（框架示例；具体功能后续实现） */
export const TS_FEATURES: LanguageFeature[] = [
  {
    id: 'ts.function.references',
    label: '查找引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['function', 'method', 'constructor'],
  },
  {
    id: 'ts.function.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['function', 'method', 'constructor'],
  },
  {
    id: 'ts.variable.tracePrevious',
    label: '追溯变量',
    menuLabel: '追溯${kind} ${name}',
    appliesTo: ['variable', 'constant', 'property', 'field', 'parameter'],
  },
  {
    id: 'ts.variable.traceNext',
    label: '跟踪变量',
    menuLabel: '跟踪${kind} ${name}',
    appliesTo: ['variable', 'constant', 'property', 'field', 'parameter'],
  },
  {
    id: 'ts.variable.references',
    label: '查找变量引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['variable', 'constant', 'property', 'field', 'parameter'],
  },
  {
    id: 'ts.type.references',
    label: '查找类型引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['class', 'interface', 'typeAlias', 'enum', 'typeParameter'],
  },
  {
    id: 'ts.type.members',
    label: '查找成员',
    menuLabel: '查找${kind} ${name} 成员',
    appliesTo: ['class', 'interface', 'enum'],
  },
];

import type { LanguageFeature } from '../features';

/** C 暴露给外部的功能表；只描述，不实现 */
export const C_FEATURES: LanguageFeature[] = [
  {
    id: 'c.function.references',
    label: '查找引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['function', 'method'],
  },
  {
    id: 'c.function.incoming',
    label: '查找被引用',
    menuLabel: '查找${kind} ${name} 被引用',
    appliesTo: ['function', 'method'],
  },
  {
    id: 'c.function.outgoing',
    label: '查找内部引用',
    menuLabel: '查找${kind} ${name} 内部引用',
    appliesTo: ['function', 'method'],
  },
  {
    id: 'c.function.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['function', 'method'],
  },
  {
    id: 'c.variable.tracePrevious',
    label: '追溯变量',
    menuLabel: '追溯${kind} ${name}',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'c.variable.traceNext',
    label: '跟踪变量',
    menuLabel: '跟踪${kind} ${name}',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'c.variable.references',
    label: '查找变量引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'c.variable.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'c.type.references',
    label: '查找类型引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['struct', 'union', 'enum', 'typeAlias', 'typeParameter'],
  },
  {
    id: 'c.type.members',
    label: '查找成员',
    menuLabel: '查找${kind} ${name} 成员',
    appliesTo: ['struct', 'union'],
  },
  {
    id: 'c.type.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['struct', 'union', 'enum', 'typeAlias', 'typeParameter'],
  },
  {
    id: 'c.enumMember.references',
    label: '查找枚举成员引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['enumMember'],
  },
  {
    id: 'c.macro.references',
    label: '查找宏引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['macro'],
  },
  {
    id: 'c.macro.definition',
    label: '查找宏定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['macro'],
  },
];

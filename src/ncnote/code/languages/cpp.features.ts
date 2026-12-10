import type { LanguageFeature } from '../features';

/** C++ 暴露给外部的功能表；只描述，不实现 */
export const CPP_FEATURES: LanguageFeature[] = [
  {
    id: 'cpp.function.references',
    label: '查找引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['function', 'method', 'constructor', 'destructor', 'operator'],
  },
  {
    id: 'cpp.function.incoming',
    label: '查找被引用',
    menuLabel: '查找${kind} ${name} 被引用',
    appliesTo: ['function', 'method', 'constructor', 'destructor', 'operator'],
  },
  {
    id: 'cpp.function.outgoing',
    label: '查找内部引用',
    menuLabel: '查找${kind} ${name} 内部引用',
    appliesTo: ['function', 'method', 'constructor', 'destructor', 'operator'],
  },
  {
    id: 'cpp.function.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['function', 'method', 'constructor', 'destructor', 'operator'],
  },
  {
    id: 'cpp.variable.tracePrevious',
    label: '追溯变量',
    menuLabel: '追溯${kind} ${name}',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'cpp.variable.traceNext',
    label: '跟踪变量',
    menuLabel: '跟踪${kind} ${name}',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'cpp.variable.references',
    label: '查找变量引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'cpp.variable.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['variable', 'field', 'constant', 'property', 'parameter'],
  },
  {
    id: 'cpp.type.references',
    label: '查找类型引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['class', 'struct', 'union', 'enum', 'interface', 'trait', 'typeAlias', 'typeParameter'],
  },
  {
    id: 'cpp.type.members',
    label: '查找成员',
    menuLabel: '查找${kind} ${name} 成员',
    appliesTo: ['class', 'struct', 'union', 'interface', 'trait'],
  },
  {
    id: 'cpp.type.derived',
    label: '查找派生/实现',
    menuLabel: '查找${kind} ${name} 派生/实现',
    appliesTo: ['class', 'struct', 'interface', 'trait'],
  },
  {
    id: 'cpp.type.definition',
    label: '查找定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['class', 'struct', 'union', 'enum', 'interface', 'trait', 'typeAlias', 'typeParameter'],
  },
  {
    id: 'cpp.enumMember.references',
    label: '查找枚举成员引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['enumMember'],
  },
  {
    id: 'cpp.namespace.references',
    label: '查找命名空间引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['namespace', 'module'],
  },
  {
    id: 'cpp.macro.references',
    label: '查找宏引用',
    menuLabel: '查找${kind} ${name} 引用',
    appliesTo: ['macro'],
  },
  {
    id: 'cpp.macro.definition',
    label: '查找宏定义',
    menuLabel: '查找${kind} ${name} 定义',
    appliesTo: ['macro'],
  },
];

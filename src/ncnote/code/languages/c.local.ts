import type { LocalRule } from '../local';

/**
 * C 的局部规则（L2）。
 *
 * 规则是 C 独有的，不与其他语言共享。
 * 依赖语义的事实（selfKind / groupOwnerKind / isDeclaration）由调用方
 * 在 classifyLocally 的 resolveSymbol 里预先解析。
 *
 * 目前覆盖：
 * - 简单直邻声明：类型关键字/typedef 类型名 + 紧邻标识符；
 * - 直接调用：函数/方法符号 + 紧邻的括号组；
 * - 直接参数：调用组内、前后都是边界的符号；
 * - 链式调用：组后组（(*fp)(x)），置信度较低；
 * - 强制转换：内置类型/typedef 的 (T)(x)，优先级高于链式调用；
 * - 调用组内的表达式符号：operand（弱规则）。
 *
 * 复杂声明（指针/数组/函数指针/多声明符/struct body）交给 L3 的 c.declaration.ts。
 * 尚未覆盖（记录在此，避免误以为已处理）：
 * - 宏调用（需要 #define 注册表或语义 detail）；
 * - (int)(x) 与 (fp)(x) 在无语义时的区分（内置类型/typedef 已覆盖，未知类型仍会落到 chained）；
 * - 函数指针声明 typedef int (*F)(int)（组后组也会命中，需要声明规则先行）；
 * - K&R 参数声明、函数指针参数、可变参数等。
 */
export const C_LOCAL_RULES: LocalRule[] = [
  {
    id: 'c.decl.field.keyword',
    priority: 18,
    when: {
      nearestScopeKind: ['class', 'struct', 'union', 'enum', 'interface', 'trait', 'object'],
      prevKind: 'keyword',
      prevValue: [
        'void',
        'char',
        'short',
        'int',
        'long',
        'float',
        'double',
        'signed',
        'unsigned',
        '_Bool',
        '_Complex',
        '_Imaginary',
        '_Atomic',
        'auto',
        'const',
        'volatile',
        'restrict',
      ],
    },
    set: { refType: 'declaration', kind: 'field', confidence: 0.9 },
  },
  {
    id: 'c.decl.field.type',
    priority: 18,
    when: {
      nearestScopeKind: ['class', 'struct', 'union', 'enum', 'interface', 'trait', 'object'],
      prevSymbolKind: ['typeAlias', 'struct', 'union', 'enum', 'class'],
    },
    set: { refType: 'declaration', kind: 'field', confidence: 0.9 },
  },
  {
    id: 'c.member.call',
    priority: 25,
    when: {
      prevValue: ['.', '->'],
      nextGroupOpen: '(',
      selfKind: ['function', 'method'],
      selfIsDeclaration: false,
    },
    set: { refTypes: ['access', 'call'], confidence: 0.9 },
  },
  {
    id: 'c.member.operand',
    priority: 14,
    when: {
      prevValue: ['.', '->'],
      nextKind: 'operator',
    },
    set: { refTypes: ['access', 'operand'], confidence: 0.6 },
  },
  {
    id: 'c.member.access',
    priority: 12,
    when: {
      prevValue: ['.', '->'],
    },
    set: { refType: 'access', confidence: 0.9 },
  },
  {
    id: 'c.decl.simple.keyword',
    priority: 15,
    when: {
      prevKind: 'keyword',
      prevValue: [
        'void',
        'char',
        'short',
        'int',
        'long',
        'float',
        'double',
        'signed',
        'unsigned',
        '_Bool',
        '_Complex',
        '_Imaginary',
        '_Atomic',
        'auto',
        'const',
        'volatile',
        'restrict',
      ],
    },
    set: { refType: 'declaration', kind: 'unknown', confidence: 0.9 },
  },
  {
    id: 'c.decl.simple.type',
    priority: 15,
    when: {
      prevSymbolKind: ['typeAlias', 'struct', 'union', 'enum', 'class'],
    },
    set: { refType: 'declaration', kind: 'unknown', confidence: 0.9 },
  },
  {
    id: 'c.callee.direct',
    priority: 20,
    when: {
      nextGroupOpen: '(',
      selfKind: ['function', 'method'],
      selfIsDeclaration: false,
    },
    set: { refType: 'call', confidence: 0.9 },
  },
  {
    id: 'c.argument.direct',
    priority: 20,
    when: {
      parentGroupOpen: '(',
      groupOwnerKind: ['function', 'method'],
      groupOwnerIsDeclaration: false,
      afterCommaOrOpen: true,
      beforeCommaOrClose: true,
    },
    set: { refType: 'argument', confidence: 0.9 },
  },
  {
    id: 'c.cast.builtin',
    priority: 30,
    when: {
      parentGroupOpen: '(',
      groupOwnerIsGroup: true,
      groupOwnerInnerKeyword: [
        'void',
        'char',
        'short',
        'int',
        'long',
        'float',
        'double',
        'signed',
        'unsigned',
        '_Bool',
        '_Complex',
      ],
    },
    set: { refType: 'operand', confidence: 0.9 },
  },
  {
    id: 'c.cast.type',
    priority: 30,
    when: {
      parentGroupOpen: '(',
      groupOwnerIsGroup: true,
      groupOwnerInnerKind: ['typeAlias', 'struct', 'enum', 'union'],
    },
    set: { refType: 'operand', confidence: 0.9 },
  },
  {
    id: 'c.call.chained',
    priority: 10,
    when: {
      parentGroupOpen: '(',
      groupOwnerIsGroup: true,
      afterCommaOrOpen: true,
      beforeCommaOrClose: true,
    },
    set: { refType: 'argument', confidence: 0.6 },
  },
  {
    id: 'c.operand.in-call',
    priority: 1,
    when: {
      parentGroupOpen: '(',
      groupOwnerKind: ['function', 'method'],
      groupOwnerIsDeclaration: false,
    },
    set: { refType: 'operand', confidence: 0.6 },
  },
];

import { CONFIDENCE } from '../confidence';
import type { SymbolKind } from '../kinds';
import type { GroupNode, Node, TokenNode } from '../nodes';
import { nodeRef } from '../refs';
import type { RefSink } from '../refs';
import { splitTopLevel } from '../split';

/**
 * C 的 L3 声明分析（完整版的手写结构解析）。
 *
 * 覆盖：
 * - 类型说明符 / 存储类 / 限定符 / typedef；
 * - struct/union/enum（含 body、members、enum 成员）；
 * - 多声明符、指针、数组、函数声明符、函数指针、括号声明符；
 * - 参数列表、字段、位域、初始化器（只跳过，不分析表达式）。
 *
 * 不覆盖：
 * - 宏展开后的类型名；
 * - typeof/_Atomic 的复杂形式；
 * - 初始化器内部的表达式引用（交给表达式分析器）；
 * - 跨行声明（单行 L3）。
 */

const TYPE_KEYWORDS = new Set([
  'void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned',
  '_Bool', '_Complex', '_Imaginary',
]);

const STORAGE_KEYWORDS = new Set([
  'extern', 'static', 'auto', 'register', 'typedef', 'inline', '_Noreturn', '_Thread_local',
]);

const QUALIFIER_KEYWORDS = new Set(['const', 'volatile', 'restrict', '_Atomic']);

const TAG_KEYWORDS = new Set(['struct', 'union', 'enum']);

interface DeclarationContext {
  field?: boolean;
  parameter?: boolean;
  typedef?: boolean;
  /** 类型说明符里出现了 const（作用于对象本身，除非后面还有指针） */
  baseConst?: boolean;
  /** 本地索引：名字 → 类型 kind（typedef/struct/enum/…） */
  typeKind?: (name: string) => SymbolKind | undefined;
  /** 初始化器表达式分析（由 C 编排注入） */
  analyzeExpression?: (nodes: Node[], sink: RefSink) => void;
}

interface DeclaratorResult {
  name?: TokenNode;
  pointer: boolean;
  pointerConst: boolean;
  isFunction: boolean;
  parenthesized: boolean;
}

function isToken(node: Node | undefined, value: string): node is TokenNode {
  return Boolean(node && node.kind === 'token' && node.token.value === value);
}

function isKeyword(node: Node | undefined): node is TokenNode {
  return Boolean(node && node.kind === 'token' && node.token.kind === 'keyword');
}

function isIdentifier(node: Node | undefined): node is TokenNode {
  return Boolean(node && node.kind === 'token' && node.token.kind === 'identifier');
}

function isGroup(node: Node | undefined, open?: string): node is GroupNode {
  return Boolean(node && node.kind === 'group' && (!open || node.open.value === open));
}

function emitTypeRef(
  node: TokenNode,
  sink: RefSink,
  context: DeclarationContext,
  kind?: SymbolKind,
): void {
  const resolved = kind ?? context.typeKind?.(node.token.value) ?? 'unknown';
  sink.emit(
    nodeRef(node, {
      kind: resolved,
      refType: 'type',
      confidence: CONFIDENCE.structure,
    }),
  );
}

function findTopLevelValue(nodes: Node[], value: string): number {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node?.kind === 'token' && node.token.value === value) {
      return index;
    }
  }
  return -1;
}

/** 粗略判断一行是否以声明关键字开头（typedef 类型名开头的声明需要语义/调用方判断） */
export function isCDeclarationStart(nodes: Node[]): boolean {
  const first = nodes[0];
  if (!first || first.kind !== 'token' || first.token.kind !== 'keyword') {
    return false;
  }
  const value = first.token.value;
  return (
    TYPE_KEYWORDS.has(value) ||
    STORAGE_KEYWORDS.has(value) ||
    QUALIFIER_KEYWORDS.has(value) ||
    TAG_KEYWORDS.has(value)
  );
}

/** 解析一个声明语句（可含多个分号分隔的语句） */
export function analyzeCDeclaration(
  nodes: Node[],
  sink: RefSink,
  context: DeclarationContext = {},
): void {
  const statements = splitTopLevel(nodes, ';');
  for (const statement of statements) {
    if (statement.length > 0) {
      parseDeclarationStatement(statement, sink, context);
    }
  }
}

function parseDeclarationStatement(
  nodes: Node[],
  sink: RefSink,
  context: DeclarationContext,
): void {
  let index = 0;
  let sawType = false;
  let isTypedef = Boolean(context.typedef);
  let baseConst = Boolean(context.baseConst);

  while (index < nodes.length) {
    const node = nodes[index];
    if (!node) {
      break;
    }

    if (isKeyword(node)) {
      const value = node.token.value;
      if (value === 'typedef') {
        isTypedef = true;
        index += 1;
        continue;
      }
      if (STORAGE_KEYWORDS.has(value)) {
        index += 1;
        continue;
      }
      if (QUALIFIER_KEYWORDS.has(value)) {
        if (value === 'const') {
          baseConst = true;
        }
        // _Atomic(type) 当作类型说明符整体消费
        if (value === '_Atomic' && isGroup(nodes[index + 1], '(')) {
          sawType = true;
          index += 2;
          continue;
        }
        index += 1;
        continue;
      }
      if (TYPE_KEYWORDS.has(value)) {
        sawType = true;
        index += 1;
        continue;
      }
      if (TAG_KEYWORDS.has(value)) {
        index = parseTagSpecifier(nodes, index, sink, context);
        sawType = true;
        continue;
      }
      break;
    }

    if (isIdentifier(node)) {
      if (!sawType) {
        // 第一个标识符作为 typedef 类型名（T x）
        emitTypeRef(node, sink, context);
        sawType = true;
        index += 1;
        continue;
      }
      break;
    }

    // 组、指针、其他 token：进入声明符
    break;
  }

  if (!sawType) {
    return;
  }

  const rest = nodes.slice(index);
  if (rest.length === 0) {
    return;
  }

  const declarators = splitTopLevel(rest, ',');
  for (const declarator of declarators) {
    parseDeclaratorSegment(declarator, sink, {
      ...context,
      typedef: isTypedef,
      baseConst,
    });
  }
}

function parseDeclaratorSegment(
  nodes: Node[],
  sink: RefSink,
  context: DeclarationContext,
): void {
  let declaration = nodes;

  // 初始化器：声明符取 = 前面，初始化器交给表达式分析
  const equals = findTopLevelValue(declaration, '=');
  const initializer = equals >= 0 ? declaration.slice(equals + 1) : [];
  if (equals >= 0) {
    declaration = declaration.slice(0, equals);
  }
  // 位域：取 : 前面的声明符
  const colon = findTopLevelValue(declaration, ':');
  if (colon >= 0) {
    declaration = declaration.slice(0, colon);
  }

  if (declaration.length === 0) {
    return;
  }

  const parsed = parseDeclarator(declaration, sink, context);
  if (!parsed?.name) {
    return;
  }
  let kind: SymbolKind;
  if (context.typedef) {
    kind = 'typeAlias';
  } else if (context.field) {
    kind = 'field';
  } else if (parsed.isFunction && !(parsed.parenthesized && parsed.pointer)) {
    kind = 'function';
  } else if (context.parameter) {
    kind = 'variable';
  } else if ((context.baseConst && !parsed.pointer) || parsed.pointerConst) {
    kind = 'constant';
  } else {
    kind = 'variable';
  }

  sink.emitDeclaration(parsed.name, kind, CONFIDENCE.structure);

  if (initializer.length > 0) {
    context.analyzeExpression?.(initializer, sink);
  }
}

function parseDeclarator(
  nodes: Node[],
  sink: RefSink,
  context: DeclarationContext,
): DeclaratorResult | undefined {
  let index = 0;
  let pointer = false;
  let pointerConst = false;

  // 前置指针 *
  while (index < nodes.length && isToken(nodes[index], '*')) {
    pointer = true;
    index += 1;
    while (index < nodes.length) {
      const qualifier = nodes[index];
      if (!isKeyword(qualifier) || !QUALIFIER_KEYWORDS.has(qualifier.token.value)) {
        break;
      }
      if (qualifier.token.value === 'const') {
        pointerConst = true;
      }
      index += 1;
    }
  }

  let name: TokenNode | undefined;
  let isFunction = false;
  let parenthesized = false;
  let pointerInParen = false;
  let pointerConstInParen = false;

  const current = nodes[index];
  if (isIdentifier(current)) {
    name = current;
    index += 1;
  } else if (isGroup(current, '(')) {
    const inner = parseDeclarator(current.children, sink, context);
    if (inner) {
      name = inner.name;
      isFunction = inner.isFunction;
      pointerInParen = inner.pointer;
      pointerConstInParen = inner.pointerConst;
    }
    parenthesized = true;
    index += 1;
  }

  // 后缀：数组 / 函数参数
  while (index < nodes.length) {
    const node = nodes[index];
    if (isGroup(node, '[')) {
      index += 1;
      continue;
    }
    if (isGroup(node, '(')) {
      isFunction = true;
      parseParameters(node, sink, context);
      index += 1;
      continue;
    }
    break;
  }

  return {
    name,
    pointer: pointer || pointerInParen,
    pointerConst: pointerConst || pointerConstInParen,
    isFunction,
    parenthesized,
  };
}

function parseParameters(group: GroupNode, sink: RefSink, context: DeclarationContext): void {
  const parameters = splitTopLevel(group.children, ',');
  for (const parameter of parameters) {
    if (parameter.length === 0) {
      continue;
    }
    // void / ...
    if (parameter.length === 1) {
      const only = parameter[0];
      if (isToken(only, 'void') || isToken(only, '...')) {
        continue;
      }
    }
    if (parameter.some((node) => isToken(node, '...'))) {
      continue;
    }
    parseDeclarationStatement(parameter, sink, {
      ...context,
      field: false,
      parameter: true,
      typedef: false,
    });
  }
}

function parseTagSpecifier(
  nodes: Node[],
  start: number,
  sink: RefSink,
  context: DeclarationContext,
): number {
  const tagKeyword = nodes[start];
  if (!tagKeyword || tagKeyword.kind !== 'token') {
    return start + 1;
  }
  const tagKind = tagKeyword.token.value as 'struct' | 'union' | 'enum';
  let index = start + 1;

  let tag: TokenNode | undefined;
  const candidate = nodes[index];
  if (isIdentifier(candidate)) {
    tag = candidate;
    index += 1;
  }

  const body = nodes[index];
  if (isGroup(body, '{')) {
    parseTagBody(tagKind, body, sink, context);
    index += 1;
    if (tag) {
      sink.emitDeclaration(tag, tagKind, CONFIDENCE.structure);
    }
    return index;
  }

  if (tag) {
    emitTypeRef(tag, sink, context, tagKind);
  }
  return index;
}

function parseTagBody(
  tagKind: 'struct' | 'union' | 'enum',
  body: GroupNode,
  sink: RefSink,
  context: DeclarationContext,
): void {
  if (tagKind === 'enum') {
    const members = splitTopLevel(body.children, ',');
    for (const member of members) {
      const first = member.find((node) => isIdentifier(node));
      if (first) {
        sink.emitDeclaration(first, 'enumMember', CONFIDENCE.structure);
      }
    }
    return;
  }

  const members = splitTopLevel(body.children, ';');
  for (const member of members) {
    if (member.length > 0) {
      parseDeclarationStatement(member, sink, {
        ...context,
        field: true,
        parameter: false,
        typedef: false,
      });
    }
  }
}

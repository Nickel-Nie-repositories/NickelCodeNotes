import type { GroupNode, Node, TokenNode } from '../nodes';
import { buildNodeTree } from '../nodes';
import { createRefSink } from '../refs';
import { findEnclosingScopes } from '../scope';
import { splitTopLevel } from '../split';
import { tokenizeLine } from '../tokenize';
import type { SymbolKind } from '../kinds';
import type {
  AnalyzedLineRef,
  LanguageLineContext,
  LineAnalysis,
} from '../types';
import { lineIsIncomplete, normalizeRefs } from '../utils';
import { isCDeclarationStart } from './c.declaration';
import { analyzeCppDeclaration } from './cpp.declaration';
import { analyzeCExpression } from './c.expression';
import { analyzeCPreprocessor, isCPreprocessorLine } from './c.preprocessor';
import { CPP_LEX } from './cpp.lex';
import { lookupProjectKind, upsertProjectSymbol } from '../projectIndex';

/**
 * C++ 的第一个版本：先覆盖容器/命名空间/枚举/using，其余交给 C 的声明/表达式解析。
 *
 * 已覆盖：
 * - class/struct/union/enum/namespace/using 的声明；
 * - class body 单行字段/方法（方法把 kind 从 function 改为 method）；
 * - C++ 说明符（constexpr/virtual/explicit/friend...）、引用 &；
 * - #include/#define。
 *
 * 未覆盖：
 * - 模板参数、继承 base 列表的 type refs、构造/析构、new/delete 的 construct、
 *   std:: 限定名、lambda、运算符重载、raw string。
 */

const TYPE_MAP_RE =
  /\b(?:class|struct|union|enum(?:\s+class)?|using|typedef)\s+([A-Za-z_$][\w$]*)/g;

interface CppTypeEntry {
  kind: SymbolKind;
}

interface CppDocumentTypes {
  map: Map<string, CppTypeEntry>;
}

function collectTypes(documentText: string): CppDocumentTypes {
  const map = new Map<string, CppTypeEntry>();
  for (const match of documentText.matchAll(TYPE_MAP_RE)) {
    const name = match[1];
    if (!name) {
      continue;
    }
    const text = match[0];
    let kind: SymbolKind = 'typeAlias';
    if (/\bclass\b/.test(text)) kind = 'class';
    else if (/\bstruct\b/.test(text)) kind = 'struct';
    else if (/\bunion\b/.test(text)) kind = 'union';
    else if (/\benum\b/.test(text)) kind = 'enum';
    map.set(name, { kind });
  }
  // 模板参数 typename T / class T
  for (const match of documentText.matchAll(/\b(?:typename|class)\s+([A-Za-z_$][\w$]*)/g)) {
    const name = match[1];
    if (name && !map.has(name)) {
      map.set(name, { kind: 'typeParameter' });
    }
  }
  return { map };
}

function typeKindOf(types: CppDocumentTypes, name: string): SymbolKind | undefined {
  return types.map.get(name)?.kind ?? lookupProjectKind(name);
}

function firstIdentifier(nodes: Node[]): TokenNode | undefined {
  for (const node of nodes) {
    if (node.kind === 'token' && node.token.kind === 'identifier') {
      return node;
    }
    if (node.kind === 'group') {
      const inner = firstIdentifier(node.children);
      if (inner) {
        return inner;
      }
    }
  }
  return undefined;
}

function findGroup(nodes: Node[], open: string): GroupNode | undefined {
  return nodes.find((node): node is GroupNode => node.kind === 'group' && node.open.value === open);
}

function isToken(node: Node | undefined, value: string): boolean {
  return Boolean(node && node.kind === 'token' && node.token.value === value);
}

function isAccessLabel(nodes: Node[]): boolean {
  const first = nodes[0];
  return Boolean(
    nodes.length === 2 &&
      first?.kind === 'token' &&
      (first.token.value === 'public' || first.token.value === 'private' || first.token.value === 'protected') &&
      isToken(nodes[1], ':'),
  );
}

function stripAccessLabel(nodes: Node[]): Node[] {
  if (nodes.length > 1 && isToken(nodes[1], ':')) {
    const first = nodes[0];
    if (
      first?.kind === 'token' &&
      (first.token.value === 'public' || first.token.value === 'private' || first.token.value === 'protected')
    ) {
      return nodes.slice(2);
    }
  }
  return nodes;
}

interface CppMemberContext {
  field: boolean;
  methodScope: boolean;
}

function emitCppDeclaration(
  nodes: Node[],
  sink: ReturnType<typeof createRefSink>,
  types: CppDocumentTypes,
  context: CppMemberContext,
): void {
  if (nodes.length === 0) {
    return;
  }
  const typeKind = (name: string) => typeKindOf(types, name);
  const expression = (children: Node[], target: ReturnType<typeof createRefSink>): void => {
    analyzeCExpression(children, target, {
      typeKind,
      symbolKind: (name) => typeKindOf(types, name),
    });
  };

  const temp: AnalyzedLineRef[] = [];
  analyzeCppDeclaration(nodes, createRefSink(temp), {
    field: context.field,
    typeKind,
    analyzeExpression: expression,
  });

  for (const ref of temp) {
    if (context.methodScope && ref.kind === 'function' && ref.refType === 'declaration') {
      sink.emit({ ...ref, kind: 'method' });
    } else {
      sink.emit(ref);
    }
  }
}

function parseCppContainer(
  nodes: Node[],
  sink: ReturnType<typeof createRefSink>,
  types: CppDocumentTypes,
): void {
  const keyword = nodes[0];
  if (!keyword || keyword.kind !== 'token') {
    return;
  }
  const kind = keyword.token.value as 'class' | 'struct' | 'union';
  const name = firstIdentifier(nodes.slice(1));
  if (!name) {
    return;
  }
  sink.emitDeclaration(name, kind, 0.9);

  // 类/模板声明只解析到 { 为止；成员由后续行按作用域解析
}

function parseCppMembers(
  nodes: Node[],
  sink: ReturnType<typeof createRefSink>,
  types: CppDocumentTypes,
  context: CppMemberContext,
): void {
  for (const raw of splitTopLevel(nodes, ';')) {
    const member = stripAccessLabel(raw);
    if (member.length === 0 || isAccessLabel(member)) {
      continue;
    }
    emitCppDeclaration(member, sink, types, context);
  }
}

function parseCppEnum(
  nodes: Node[],
  sink: ReturnType<typeof createRefSink>,
  types: CppDocumentTypes,
): void {
  let index = 1;
  if (isToken(nodes[index], 'class') || isToken(nodes[index], 'struct')) {
    index += 1;
  }
  const name = firstIdentifier(nodes.slice(index));
  const body = findGroup(nodes, '{');
  if (name) {
    sink.emitDeclaration(name, 'enum', 0.9);
  }
  if (!body) {
    return;
  }
  for (const raw of splitTopLevel(body.children, ',')) {
    const first = firstIdentifier(raw);
    if (first) {
      sink.emitDeclaration(first, 'enumMember', 0.9);
    }
  }
  // 枚举本身也进入类型表
  if (name) {
    types.map.set(name.token.value, { kind: 'enum' });
  }
}

function parseCppNamespace(
  nodes: Node[],
  sink: ReturnType<typeof createRefSink>,
  types: CppDocumentTypes,
): void {
  const name = firstIdentifier(nodes.slice(1));
  if (name) {
    sink.emitDeclaration(name, 'namespace', 0.9);
  }
  const body = findGroup(nodes, '{');
  if (body) {
    parseCppMembers(body.children, sink, types, { field: false, methodScope: false });
  }
}

function parseCppUsing(
  nodes: Node[],
  sink: ReturnType<typeof createRefSink>,
): void {
  // using namespace X; 不产类型符号
  if (isToken(nodes[1], 'namespace')) {
    return;
  }
  const name = firstIdentifier(nodes.slice(1));
  if (name) {
    sink.emitDeclaration(name, 'typeAlias', 0.9);
  }
}

interface TemplatePrefix {
  params: TokenNode[];
  rest: Node[];
}

/** 去掉 template <...> 前缀；收集 typename/class 参数 */
function stripTemplatePrefix(nodes: Node[]): TemplatePrefix | null {
  if (!isToken(nodes[0], 'template')) {
    return null;
  }
  const openIndex = nodes.findIndex((node) => isToken(node, '<'));
  if (openIndex < 0) {
    return { params: [], rest: [] };
  }
  let depth = 0;
  let closeIndex = -1;
  for (let index = openIndex; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!node || node.kind !== 'token') {
      continue;
    }
    if (node.token.value === '<') {
      depth += 1;
    } else if (node.token.value === '>') {
      depth -= 1;
      if (depth === 0) {
        closeIndex = index;
        break;
      }
    }
  }
  if (closeIndex < 0) {
    return { params: [], rest: [] };
  }

  const params: TokenNode[] = [];
  for (let index = openIndex + 1; index < closeIndex; index += 1) {
    const node = nodes[index];
    if (!node || node.kind !== 'token' || node.token.kind !== 'keyword') {
      continue;
    }
    if (node.token.value !== 'typename' && node.token.value !== 'class') {
      continue;
    }
    const name = nodes[index + 1];
    if (name?.kind === 'token' && name.token.kind === 'identifier') {
      params.push(name);
    }
  }

  return { params, rest: nodes.slice(closeIndex + 1) };
}

const CONSTRUCTOR_SPECIFIERS = new Set(['explicit', 'virtual', 'inline']);

function stripConstructorSpecifiers(nodes: Node[]): Node[] {
  let index = 0;
  while (index < nodes.length) {
    const node = nodes[index];
    if (node?.kind === 'token' && node.token.kind === 'keyword' && CONSTRUCTOR_SPECIFIERS.has(node.token.value)) {
      index += 1;
      continue;
    }
    break;
  }
  return nodes.slice(index);
}

/** 构造函数/析构函数：ClassName(...) / ~ClassName(...) */
function tryParseConstructor(
  nodes: Node[],
  className: string | undefined,
  sink: ReturnType<typeof createRefSink>,
): boolean {
  if (!className) {
    return false;
  }
  const stripped = stripConstructorSpecifiers(nodes);
  const first = stripped[0];

  // 析构：~ClassName(...)
  if (isToken(first, '~')) {
    const name = stripped[1];
    const args = stripped[2];
    if (
      name?.kind === 'token' &&
      name.token.kind === 'identifier' &&
      name.token.value === className &&
      args?.kind === 'group' &&
      args.open.value === '('
    ) {
      sink.emitDeclaration(name, 'destructor', 0.9);
      return true;
    }
    return false;
  }

  // 构造：ClassName(...) 或 ClassName::ClassName(...)
  if (!first || first.kind !== 'token' || first.token.kind !== 'identifier') {
    return false;
  }
  if (first.token.value !== className) {
    return false;
  }
  if (isToken(stripped[1], '::')) {
    const name = stripped[2];
    const args = stripped[3];
    if (
      name?.kind === 'token' &&
      name.token.kind === 'identifier' &&
      name.token.value === className &&
      args?.kind === 'group' &&
      args.open.value === '('
    ) {
      sink.emitDeclaration(name, 'constructor', 0.9);
      return true;
    }
    return false;
  }
  if (stripped[1]?.kind === 'group' && stripped[1].open.value === '(') {
    sink.emitDeclaration(first, 'constructor', 0.9);
    return true;
  }
  return false;
}

const CPP_DECLARATION_SPECIFIERS = new Set([
  'constexpr', 'consteval', 'constinit', 'virtual', 'explicit', 'friend', 'inline',
  'static', 'extern', 'auto', 'mutable',
]);

function isCppDeclarationStart(nodes: Node[]): boolean {
  const first = nodes[0];
  if (!first || first.kind !== 'token' || first.token.kind !== 'keyword') {
    return false;
  }
  return CPP_DECLARATION_SPECIFIERS.has(first.token.value);
}

const CLASS_SCOPE_KINDS = new Set<SymbolKind>(['class', 'struct', 'union', 'interface', 'trait', 'object']);

export async function analyzeCppLine(
  lineText: string,
  context: LanguageLineContext,
): Promise<LineAnalysis> {
  const tokens = tokenizeLine(lineText, CPP_LEX, {
    path: context.documentKey ?? '',
    line: context.line + 1,
    column: 1,
    language: 'cpp',
  });
  const tree = buildNodeTree(tokens);
  const incomplete = lineIsIncomplete(tokens);

  if (isCPreprocessorLine(tree.children)) {
    const refs: AnalyzedLineRef[] = [];
    analyzeCPreprocessor(tree.children, createRefSink(refs));
    return { refs: normalizeRefs(refs), incomplete };
  }

  const refs: AnalyzedLineRef[] = [];
  const sink = createRefSink(refs);
  const types = collectTypes(context.documentText);
  const scopes = findEnclosingScopes(context.documentText, context.line);
  const nearest = [...scopes].reverse().find((scope) => scope.kind !== 'block');
  const classScope = nearest && CLASS_SCOPE_KINDS.has(nearest.kind) ? nearest : undefined;
  const methodScope = Boolean(classScope);

  let nodes = tree.children;

  // template <...>：先收集类型参数，再把剩余部分当普通声明/类头
  if (isToken(nodes[0], 'template')) {
    const prefix = stripTemplatePrefix(nodes);
    if (prefix) {
      for (const param of prefix.params) {
        sink.emitDeclaration(param, 'typeParameter', 0.9);
        types.map.set(param.token.value, { kind: 'typeParameter' });
      }
      nodes = prefix.rest;
      if (nodes.length === 0) {
        return { refs: normalizeRefs(refs), incomplete };
      }
    }
  }

  const first = nodes[0];
  const firstValue = first?.kind === 'token' ? first.token.value : '';

  if (tryParseConstructor(nodes, classScope?.name, sink)) {
    // 构造/析构已经产出 declaration
  } else if (firstValue === 'class' || firstValue === 'struct' || firstValue === 'union') {
    parseCppContainer(nodes, sink, types);
  } else if (firstValue === 'enum') {
    parseCppEnum(nodes, sink, types);
  } else if (firstValue === 'namespace') {
    parseCppNamespace(nodes, sink, types);
  } else if (firstValue === 'using') {
    parseCppUsing(nodes, sink);
  } else if (isAccessLabel(nodes)) {
    // public:/private:/protected:
  } else {
    const identifier = firstIdentifier(nodes);
    const identifierKind = identifier ? typeKindOf(types, identifier.token.value) : undefined;
    const looksLikeDeclaration =
      isCDeclarationStart(nodes) ||
      isCppDeclarationStart(nodes) ||
      Boolean(identifierKind && identifierKind !== 'unknown');

    if (looksLikeDeclaration) {
      emitCppDeclaration(nodes, sink, types, {
        field: methodScope,
        methodScope,
      });
    } else {
      analyzeCExpression(nodes, sink, {
        typeKind: (name) => typeKindOf(types, name),
        symbolKind: (name) => typeKindOf(types, name),
      });
    }
  }

  if (context.documentKey) {
    for (const ref of refs) {
      if (ref.refType !== 'declaration') {
        continue;
      }
      upsertProjectSymbol({
        name: ref.name,
        kind: ref.kind,
        uri: context.documentKey,
        line: context.line,
        start: ref.start,
        end: ref.end,
        language: 'cpp',
      });
    }
  }

  return { refs: normalizeRefs(refs), incomplete };
}

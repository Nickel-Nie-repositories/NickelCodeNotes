import type { Node, TokenNode } from '../nodes';
import { buildNodeTree } from '../nodes';
import { createRefSink } from '../refs';
import { registerFileSymbols } from '../projectIndex';
import type { ProjectSymbol } from '../projectIndex';
import { findEnclosingScopes, isContainerScope } from '../scope';
import { tokenizeLine } from '../tokenize';
import type { AnalyzedLineRef } from '../types';
import type { SymbolKind } from '../kinds';
import { C_LEX } from './c.lex';
import { analyzeCDeclaration, isCDeclarationStart } from './c.declaration';
import { analyzeCPreprocessor, isCPreprocessorLine } from './c.preprocessor';

/**
 * C 文件级符号索引：当 VS Code 没有给出 kind 时，用本地语法解析补上。
 *
 * 只是声明级索引（按行解析），不处理宏展开/条件编译/跨文件；
 * 但足以回答“这个名字在本文件里是 typedef / struct / enum / macro / function / variable”。
 */

export interface CIndexEntry {
  name: string;
  kind: SymbolKind;
  start: number;
  end: number;
  line: number;
}

export interface CFileIndex {
  entries: Map<string, CIndexEntry>;
  /** 本文件出现过的 typedef/struct/enum/union 名字，用于后续 T x 的声明判断 */
  typeNames: Set<string>;
}

const indexCache = new Map<string, { version?: number; index: CFileIndex }>();

const TYPE_KINDS = new Set<SymbolKind>(['typeAlias', 'struct', 'union', 'enum', 'class', 'interface', 'trait']);

function collectDeclarationRefs(refs: AnalyzedLineRef[]): AnalyzedLineRef[] {
  return refs.filter((ref) => ref.refType === 'declaration' || ref.refType === 'definition');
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

function indexLine(
  lineText: string,
  lineNumber: number,
  index: CFileIndex,
  knownTypes: Set<string>,
  field: boolean,
): void {
  const tokens = tokenizeLine(lineText, C_LEX, {
    path: '',
    line: lineNumber + 1,
    column: 1,
    language: 'c',
  });
  const tree = buildNodeTree(tokens);
  if (tree.children.length === 0) {
    return;
  }

  if (isCPreprocessorLine(tree.children)) {
    const refs: AnalyzedLineRef[] = [];
    analyzeCPreprocessor(tree.children, createRefSink(refs));
    for (const ref of collectDeclarationRefs(refs)) {
      index.entries.set(ref.name, {
        name: ref.name,
        kind: ref.kind,
        start: ref.start,
        end: ref.end,
        line: lineNumber,
      });
    }
    return;
  }

  const first = firstIdentifier(tree.children);
  const firstIsKnownType = Boolean(first && knownTypes.has(first.token.value));
  if (!isCDeclarationStart(tree.children) && !firstIsKnownType) {
    return;
  }

  const refs: AnalyzedLineRef[] = [];
  analyzeCDeclaration(tree.children, createRefSink(refs), { field });
  for (const ref of collectDeclarationRefs(refs)) {
    index.entries.set(ref.name, {
      name: ref.name,
      kind: ref.kind,
      start: ref.start,
      end: ref.end,
      line: lineNumber,
    });
    if (TYPE_KINDS.has(ref.kind)) {
      knownTypes.add(ref.name);
      index.typeNames.add(ref.name);
    }
  }
}

/** 解析整篇文档的声明级符号索引 */
export function indexCText(text: string): CFileIndex {
  const index: CFileIndex = { entries: new Map(), typeNames: new Set() };
  const knownTypes = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (let line = 0; line < lines.length; line += 1) {
    const scopes = findEnclosingScopes(text, line);
    const nearest = [...scopes].reverse().find((scope) => scope.kind !== 'block');
    const field = Boolean(nearest && isContainerScope(nearest.kind));
    indexLine(lines[line] ?? '', line, index, knownTypes, field);
  }
  return index;
}

/** 带缓存地获取文件索引；没有 documentKey 时每次重新解析 */
export function getCFileIndex(
  documentKey: string | undefined,
  version: number | undefined,
  text: string,
): CFileIndex {
  if (!documentKey) {
    return indexCText(text);
  }
  const cached = indexCache.get(documentKey);
  if (cached && cached.version === version) {
    return cached.index;
  }
  const index = indexCText(text);
  if (documentKey) {
    const symbols: ProjectSymbol[] = [...index.entries.values()].map((entry) => ({
      name: entry.name,
      kind: entry.kind,
      uri: documentKey,
      line: entry.line,
      start: entry.start,
      end: entry.end,
      language: 'c',
    }));
    registerFileSymbols(documentKey, symbols);
  }
  indexCache.set(documentKey, { version, index });
  return index;
}

/** 清空索引缓存（测试/文档关闭时可用） */
export function clearCFileIndexCache(): void {
  indexCache.clear();
}

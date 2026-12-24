import type { Node, TokenNode } from '../nodes';
import { buildNodeTree } from '../nodes';
import { createRefSink } from '../refs';
import { findEnclosingScopes, isContainerScope } from '../scope';
import { tokenizeLine } from '../tokenize';
import type { AnalyzedLineRef, LanguageLineContext, LineAnalysis } from '../types';
import { lineIsIncomplete, normalizeRefs } from '../utils';
import { C_LEX } from './c.lex';
import { analyzeCDeclaration, isCDeclarationStart } from './c.declaration';
import { analyzeCExpression } from './c.expression';
import { getCFileIndex } from './c.index';
import { lookupProjectKind } from '../projectIndex';
import { analyzeCPreprocessor, isCPreprocessorLine } from './c.preprocessor';

/**
 * C 的唯一分析入口：全量递归下降，不再走 L2 规则表。
 *
 * 顺序：词法 → 预处理 / 表达式 / 声明 → 本地索引补类型上下文。
 * 声明解析自己产出 declaration/type/field/constant/macro，
 * 表达式解析产出 call/argument/operand/access。
 */

const TYPE_KINDS = new Set(['typeAlias', 'struct', 'union', 'enum', 'class', 'interface', 'trait']);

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

function nearestSymbolScope(context: LanguageLineContext, documentText: string) {
  const scopes = findEnclosingScopes(documentText, context.line);
  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index];
    if (scope && scope.kind !== 'block') {
      return scope;
    }
  }
  return undefined;
}

export async function analyzeCLine(
  lineText: string,
  context: LanguageLineContext,
): Promise<LineAnalysis> {
  const tokens = tokenizeLine(lineText, C_LEX, {
    path: context.documentKey ?? '',
    line: context.line + 1,
    column: 1,
    language: 'c',
  });
  const tree = buildNodeTree(tokens);
  const incomplete = lineIsIncomplete(tokens);

  // 预处理：直接返回，后面的 L2/L3 都不参与
  if (isCPreprocessorLine(tree.children)) {
    const refs: AnalyzedLineRef[] = [];
    analyzeCPreprocessor(tree.children, createRefSink(refs));
    return { refs: normalizeRefs(refs), incomplete };
  }

  // 本地声明索引：typedef/struct/enum/macro 等类型上下文
  const index = getCFileIndex(context.documentKey, context.documentVersion, context.documentText);
  const typeKind = (name: string) => {
    const entry = index.entries.get(name);
    if (entry && TYPE_KINDS.has(entry.kind)) {
      return entry.kind;
    }
    const projectKind = lookupProjectKind(name, context.documentKey);
    return projectKind && TYPE_KINDS.has(projectKind) ? projectKind : undefined;
  };
  const symbolKind = (name: string) => index.entries.get(name)?.kind ?? lookupProjectKind(name, context.documentKey);

  const scope = nearestSymbolScope(context, context.documentText);
  const fieldScope = Boolean(scope && isContainerScope(scope.kind));

  const refs: AnalyzedLineRef[] = [];
  const sink = createRefSink(refs);
  const expression = (nodes: Node[], target: typeof sink): void => {
    analyzeCExpression(nodes, target, { typeKind, symbolKind });
  };

  const first = firstIdentifier(tree.children);
  const firstKind = first
    ? (index.entries.get(first.token.value)?.kind ?? lookupProjectKind(first.token.value, context.documentKey))
    : undefined;
  const looksLikeDeclaration =
    isCDeclarationStart(tree.children) ||
    Boolean(firstKind && TYPE_KINDS.has(firstKind));

  if (looksLikeDeclaration) {
    analyzeCDeclaration(tree.children, sink, {
      field: fieldScope,
      typeKind,
      analyzeExpression: expression,
    });
  } else {
    analyzeCExpression(tree.children, sink, { typeKind, symbolKind });
  }

  return { refs: normalizeRefs(refs), incomplete };
}

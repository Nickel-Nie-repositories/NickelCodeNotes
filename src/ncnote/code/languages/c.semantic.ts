import { buildNodeTree } from '../nodes';
import type { Node, TokenNode } from '../nodes';
import { classifyLocally } from '../local';
import { createRefSink } from '../refs';
import { findEnclosingScopes } from '../scope';
import { tokenizeLine } from '../tokenize';
import type {
  AnalyzedLineRef,
  LineAnalysis,
  ResolvedSymbolInfo,
  SemanticLineContext,
} from '../types';
import { lineIsIncomplete, normalizeRefs } from '../utils';
import { C_KEYWORDS, C_LEX } from './c.lex';
import { analyzeCDeclaration, isCDeclarationStart } from './c.declaration';
import { getCFileIndex } from './c.index';
import { C_LOCAL_RULES } from './c.local';
import { analyzeCPreprocessor, isCPreprocessorLine } from './c.preprocessor';

/**
 * C 的完整编排：词法 → 语义 → L2 → L3。
 *
 * 由 LanguageAdapter.analyzeLineAsync 调用；semantic.ts 负责提供
 * context.resolveInfo（VS Code 语义）和文档文本/行号。
 */

const TYPE_KINDS = new Set(['typeAlias', 'struct', 'union', 'enum', 'class', 'interface', 'trait']);

function collectIdentifiers(nodes: Node[], out: TokenNode[] = []): TokenNode[] {
  for (const node of nodes) {
    if (node.kind === 'group') {
      collectIdentifiers(node.children, out);
    } else if (node.kind === 'token' && node.token.kind === 'identifier') {
      out.push(node);
    }
  }
  return out;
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

export async function analyzeCLineWithSemantics(
  lineText: string,
  context: SemanticLineContext,
): Promise<LineAnalysis> {
  const tokens = tokenizeLine(lineText, { ...C_LEX, keywords: C_KEYWORDS });
  const tree = buildNodeTree(tokens);

  // 1) 预处理行：不跑 L2/语义（避免把 header 里的标识符当成员访问）
  if (isCPreprocessorLine(tree.children)) {
    const refs: AnalyzedLineRef[] = [];
    analyzeCPreprocessor(tree.children, createRefSink(refs));
    return {
      refs: normalizeRefs(refs),
      incomplete: lineIsIncomplete(tokens),
    };
  }

  // 2) 词法层符号 → 本地语法索引优先；索引没有再用 VS Code 语义
  const index = getCFileIndex(
    context.documentKey,
    context.documentVersion,
    context.documentText,
  );
  const resolved = new Map<string, ResolvedSymbolInfo>();
  for (const node of collectIdentifiers(tree.children)) {
    const name = node.token.value;
    const local = index.entries.get(name);
    if (local) {
      resolved.set(node.id, {
        kind: local.kind,
        isDeclaration:
          local.line === context.line &&
          local.start === node.start &&
          local.end === node.end,
      });
      continue;
    }

    const info = await context.resolveInfo(node.start, name);
    if (info) {
      resolved.set(node.id, info);
    }
  }

  const resolveSymbol = (node: TokenNode): ResolvedSymbolInfo | undefined => resolved.get(node.id);

  // 3) L2：用语义 kind + 作用域填局部角色
  const l2 = classifyLocally(tree.children, C_LOCAL_RULES, {
    resolveSymbol,
    enclosingScopes: findEnclosingScopes(context.documentText, context.line),
  });

  // 4) L3：声明（预处理已提前返回）
  const l3Refs: AnalyzedLineRef[] = [];
  const first = firstIdentifier(tree.children);
  const firstKind = first ? resolved.get(first.id)?.kind : undefined;
  const looksLikeDeclaration =
    isCDeclarationStart(tree.children) ||
    Boolean(firstKind && TYPE_KINDS.has(firstKind));

  if (looksLikeDeclaration) {
    analyzeCDeclaration(tree.children, createRefSink(l3Refs));
  }

  // 5) 合并：L2 0.9 优先，L3 0.6 兜底；kind 会从 L3 补到 L2 的 unknown
  const refs = normalizeRefs([...l2.refs, ...l3Refs]);
  return {
    refs,
    incomplete: lineIsIncomplete(tokens),
  };
}

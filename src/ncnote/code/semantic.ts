import * as vscode from 'vscode';
import type { AnalyzedLineRef, AnalyzeOptions, LineAnalysis, ResolvedSymbolInfo, SemanticFact } from './types';
import { analyzeLineWithMeta } from './engine';
import { getLanguageAdapter } from './languages';
import { mergeSemanticFacts } from './merge';

/**
 * 语义层：用 VS Code 的语言服务把语法层猜不出的符号类型补上。
 *
 * 流程：ref 位置 → 定义提供者 → 目标位置 → 文档符号树里最深包含该位置的符号 → kind。
 * 拿不到就保持 unknown（不阻塞、不报错）。
 */

const infoCache = new Map<string, ResolvedSymbolInfo | undefined>();
const MAX_CACHE = 500;

interface SimpleRange {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

interface SimplePosition {
  line: number;
  character: number;
}

function containsPosition(range: SimpleRange, position: SimplePosition): boolean {
  if (position.line < range.start.line || position.line > range.end.line) {
    return false;
  }
  if (position.line === range.start.line && position.character < range.start.character) {
    return false;
  }
  if (position.line === range.end.line && position.character > range.end.character) {
    return false;
  }
  return true;
}

function mapSymbolKind(kind: unknown): string | undefined {
  const name = (vscode.SymbolKind as unknown as Record<number, string>)[Number(kind)];
  return typeof name === 'string' && name ? name.toLowerCase() : undefined;
}

/** 在文档符号树里找"包含目标位置的最深符号"并返回 kind */
async function kindFromDocumentSymbols(
  uri: vscode.Uri,
  position: SimplePosition,
): Promise<string | undefined> {
  try {
    // 确保目标文档已打开，否则有些语言服务不返回符号树
    await vscode.workspace.openTextDocument(uri);
    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      uri,
    );
    if (!Array.isArray(symbols)) {
      return undefined;
    }

    let best: { kind: unknown; depth: number } | undefined;
    const walk = (list: vscode.DocumentSymbol[], depth: number): void => {
      for (const symbol of list) {
        const range = symbol.range as unknown as SimpleRange | undefined;
        if (range && containsPosition(range, position)) {
          if (!best || depth > best.depth) {
            best = { kind: symbol.kind, depth };
          }
        }
        if (Array.isArray(symbol.children) && symbol.children.length > 0) {
          walk(symbol.children, depth + 1);
        }
      }
    };
    walk(symbols, 0);
    return best ? mapSymbolKind(best.kind) : undefined;
  } catch {
    return undefined;
  }
}

/** 退路：按名字查工作区符号，用位置过滤 */
async function kindFromWorkspaceSymbols(
  name: string,
  uri: vscode.Uri | null,
  position: SimplePosition | null,
): Promise<string | undefined> {
  try {
    const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
      'vscode.executeWorkspaceSymbolProvider',
      name,
    );
    if (!Array.isArray(symbols)) {
      return undefined;
    }

    for (const symbol of symbols) {
      if (symbol.name !== name) {
        continue;
      }
      const location = symbol.location;
      if (!location) {
        continue;
      }
      if (uri && location.uri.toString() !== uri.toString()) {
        continue;
      }
      if (position && !containsPosition(location.range as unknown as SimpleRange, position)) {
        continue;
      }
      return mapSymbolKind(symbol.kind);
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function lookupInfo(
  document: vscode.TextDocument,
  position: vscode.Position,
  name: string,
): Promise<ResolvedSymbolInfo | undefined> {
  let target: { uri: vscode.Uri; position: SimplePosition } | null = null;

  try {
    const definitions = await vscode.commands.executeCommand<
      Array<vscode.Location | vscode.LocationLink>
    >('vscode.executeDefinitionProvider', document.uri, position);

    const first = Array.isArray(definitions) ? definitions[0] : undefined;
    if (first) {
      if ('targetUri' in first) {
        const range = (first.targetSelectionRange ?? first.targetRange) as unknown as SimpleRange;
        target = { uri: first.targetUri, position: range.start };
      } else {
        const range = first.range as unknown as SimpleRange;
        target = { uri: first.uri, position: range.start };
      }
    }
  } catch {
    // 定义提供者不可用：继续走工作区符号
  }

  let kind: string | undefined;
  if (target) {
    kind = await kindFromDocumentSymbols(target.uri, target.position);
    if (!kind) {
      kind = await kindFromWorkspaceSymbols(name, target.uri, target.position);
    }
  }
  if (!kind) {
    kind = await kindFromWorkspaceSymbols(name, null, null);
  }

  if (!kind && !target) {
    return undefined;
  }

  const isDeclaration = target
    ? target.uri.toString() === document.uri.toString() &&
      target.position.line === position.line &&
      target.position.character === position.character
    : undefined;

  return { kind, isDeclaration };
}

/** 解析某个位置的符号信息（kind + 是否声明自身）；失败返回 undefined */
export async function resolveSymbolInfoAt(
  document: vscode.TextDocument,
  position: vscode.Position,
  name: string,
): Promise<ResolvedSymbolInfo | undefined> {
  const key = `${document.uri.toString()}:${position.line}:${position.character}:${name}`;
  if (infoCache.has(key)) {
    return infoCache.get(key);
  }

  const info = await lookupInfo(document, position, name);
  if (infoCache.size >= MAX_CACHE) {
    infoCache.clear();
  }
  infoCache.set(key, info);
  return info;
}

/** 解析某个位置的符号类型；失败返回 undefined（调用方保留语法推断值） */
export async function resolveSymbolKindAt(
  document: vscode.TextDocument,
  position: vscode.Position,
  name: string,
): Promise<string | undefined> {
  const info = await resolveSymbolInfoAt(document, position, name);
  return info?.kind;
}

export interface EnrichOptions {
  /** 最多补多少个未知类型（避免一次触发太多语言服务请求） */
  limit?: number;
}

/**
 * 对句法记录做语义验证/补全：
 * - 每条 ref 都尝试解析 kind（不再只查 unknown）；
 * - 成功的产出 SemanticFact（refType 留空，置信度 1.0）；
 * - 用 mergeSemanticFacts 把 kind 合并回 refs。
 */
export async function enrichLineAnalysis(
  document: vscode.TextDocument,
  line: number,
  analysis: LineAnalysis,
  options: EnrichOptions = {},
): Promise<LineAnalysis> {
  const limit = options.limit ?? 16;
  const facts: SemanticFact[] = [];
  let checked = 0;

  for (const ref of analysis.refs) {
    if (checked >= limit) {
      break;
    }
    checked += 1;
    const kind = await resolveSymbolKindAt(document, new vscode.Position(line, ref.start), ref.name);
    if (!kind) {
      continue;
    }
    facts.push({
      name: ref.name,
      kind,
      start: ref.start,
      end: ref.end,
      confidence: 1,
      source: 'semantic',
    });
  }

  return {
    ...analysis,
    refs: mergeSemanticFacts(analysis.refs, facts),
    facts,
  };
}

/** 语法分析 + 语义补全（编辑器场景用这个入口） */
export async function analyzeLineWithSemantics(
  document: vscode.TextDocument,
  line: number,
  languageId: string,
  options: AnalyzeOptions & EnrichOptions = {},
): Promise<LineAnalysis> {
  const adapter = getLanguageAdapter(languageId);
  if (adapter?.analyzeLineAsync) {
    const text = document.lineAt(line).text;
    const analysis = await adapter.analyzeLineAsync(text, {
      line,
      documentText: document.getText(),
      documentKey: document.uri.toString(),
      documentVersion: document.version,
      resolveInfo: (position, name) =>
        resolveSymbolInfoAt(document, new vscode.Position(line, position), name),
    });
    return enrichLineAnalysis(document, line, analysis, options);
  }

  const analysis = analyzeLineWithMeta(document.lineAt(line).text, languageId, options);
  return enrichLineAnalysis(document, line, analysis, options);
}

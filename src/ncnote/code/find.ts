import * as vscode from 'vscode';

/**
 * 查找工具：只做"定位"，不做 UI。
 *
 * 两个入口：
 * 1. findDefinitionAt：给文件 + 位置，找定义位置（VS Code 定义提供者）；
 * 2. findSymbolsByName：给名字（任意字符串）+ 选项，找工作区符号位置。
 *
 * 返回统一成 SymbolLocation（0-based 行列），方便后续存进代码链接/展示。
 */

export interface SymbolLocation {
  uri: vscode.Uri;
  /** 0-based 行 */
  line: number;
  /** 0-based 列 */
  column: number;
  endLine?: number;
  endColumn?: number;
  name?: string;
  /** 规范小写 kind（function / class / field …） */
  kind?: string;
}

export interface DefinitionOptions {
  /** true 时取整个声明范围（LocationLink.targetRange），默认取符号名范围 */
  wholeDeclaration?: boolean;
  maxResults?: number;
  token?: vscode.CancellationToken;
}

export interface FindSymbolOptions {
  /** 精确匹配名字；默认 true。false 时保留提供者返回的模糊结果 */
  exactName?: boolean;
  /** 过滤 kind（规范小写，可多个） */
  kind?: string | string[];
  /** 过滤语言（会打开文件确认 languageId，带缓存） */
  languageId?: string | string[];
  /** 只保留这个工作区文件夹里的符号 */
  workspaceFolder?: vscode.WorkspaceFolder;
  maxResults?: number;
  token?: vscode.CancellationToken;
}

function symbolKindName(kind: unknown): string | undefined {
  const name = (vscode.SymbolKind as unknown as Record<number, string>)[Number(kind)];
  return typeof name === 'string' && name ? name.toLowerCase() : undefined;
}

function asArray<T>(value: T | T[] | undefined): T[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  return Array.isArray(value) ? value : [value];
}

function dedupe(locations: SymbolLocation[], maxResults: number): SymbolLocation[] {
  const seen = new Set<string>();
  const out: SymbolLocation[] = [];
  for (const location of locations) {
    const key = `${location.uri.toString()}:${location.line}:${location.column}:${location.name ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(location);
    if (out.length >= maxResults) {
      break;
    }
  }
  return out;
}

/**
 * 给文件 + 位置，返回所有定义位置。
 * 文件没打开时会先隐藏打开一次（部分语言服务要求文档已打开）。
 */
export async function findDefinitionAt(
  uriOrDocument: vscode.Uri | vscode.TextDocument,
  position: vscode.Position,
  options: DefinitionOptions = {},
): Promise<SymbolLocation[]> {
  const uri = 'uri' in uriOrDocument ? uriOrDocument.uri : uriOrDocument;

  try {
    await vscode.workspace.openTextDocument(uri);
  } catch {
    return [];
  }

  let results: Array<vscode.Location | vscode.LocationLink>;
  try {
    results =
      (await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>(
        'vscode.executeDefinitionProvider',
        uri,
        position,
      )) ?? [];
  } catch {
    return [];
  }

  const maxResults = options.maxResults ?? 50;
  const locations: SymbolLocation[] = [];

  for (const result of results) {
    if (options.token?.isCancellationRequested) {
      break;
    }
    if ('targetUri' in result) {
      const range = options.wholeDeclaration
        ? result.targetRange
        : (result.targetSelectionRange ?? result.targetRange);
      locations.push({
        uri: result.targetUri,
        line: range.start.line,
        column: range.start.character,
        endLine: range.end.line,
        endColumn: range.end.character,
      });
    } else {
      locations.push({
        uri: result.uri,
        line: result.range.start.line,
        column: result.range.start.character,
        endLine: result.range.end.line,
        endColumn: result.range.end.character,
      });
    }
  }

  return dedupe(locations, maxResults);
}

/**
 * 给名字（任意字符串）找工作区符号位置。
 * 底层是 vscode.executeWorkspaceSymbolProvider（模糊名称搜索），
 * 返回结果会按 exactName / kind / languageId / workspaceFolder 过滤。
 */
export async function findSymbolsByName(
  name: string,
  options: FindSymbolOptions = {},
): Promise<SymbolLocation[]> {
  const query = String(name ?? '').trim();
  if (!query) {
    return [];
  }

  let symbols: vscode.SymbolInformation[];
  try {
    symbols =
      (await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
        'vscode.executeWorkspaceSymbolProvider',
        query,
      )) ?? [];
  } catch {
    return [];
  }

  const maxResults = options.maxResults ?? 50;
  const exactName = options.exactName !== false;
  const kinds = asArray(options.kind)?.map((kind) => kind.toLowerCase());
  const languages = asArray(options.languageId);
  const languageCache = new Map<string, string | undefined>();

  const matchesName = (symbolName: string): boolean => {
    if (!exactName) {
      return true;
    }
    return (
      symbolName === query ||
      symbolName.endsWith(`.${query}`) ||
      symbolName.endsWith(`::${query}`)
    );
  };

  const languageOf = async (uri: vscode.Uri): Promise<string | undefined> => {
    const key = uri.toString();
    if (languageCache.has(key)) {
      return languageCache.get(key);
    }
    try {
      const document = await vscode.workspace.openTextDocument(uri);
      languageCache.set(key, document.languageId);
      return document.languageId;
    } catch {
      languageCache.set(key, undefined);
      return undefined;
    }
  };

  const locations: SymbolLocation[] = [];

  for (const symbol of symbols) {
    if (options.token?.isCancellationRequested) {
      break;
    }
    if (!matchesName(symbol.name)) {
      continue;
    }

    const kind = symbolKindName(symbol.kind);
    if (kinds && kinds.length > 0) {
      if (!kind || !kinds.includes(kind)) {
        continue;
      }
    }

    const uri = symbol.location.uri;
    if (options.workspaceFolder) {
      const folder = vscode.workspace.getWorkspaceFolder(uri);
      if (!folder || folder.uri.toString() !== options.workspaceFolder.uri.toString()) {
        continue;
      }
    }

    if (languages && languages.length > 0) {
      const languageId = await languageOf(uri);
      if (!languageId || !languages.includes(languageId)) {
        continue;
      }
    }

    const range = symbol.location.range;
    locations.push({
      uri,
      line: range.start.line,
      column: range.start.character,
      endLine: range.end.line,
      endColumn: range.end.character,
      name: symbol.name,
      kind,
    });

    if (locations.length >= maxResults) {
      break;
    }
  }

  return dedupe(locations, maxResults);
}

/** 注释/字符串的词法描述：用来在全文搜索时跳过注释 */
export interface CommentSyntax {
  /** 行注释前缀，如 ['//', '#'] */
  lineComments?: string[];
  /** 块注释起止符，如 [['/*', '*\/']] 或 [['"""', '"""']] */
  blockComments?: Array<[string, string]>;
  /** 字符串定界符；用于避免把字符串里的 // 当成注释 */
  strings?: Array<{ open: string; close: string; escape?: boolean }>;
  /** 跨行字符串（Python 三引号、JS 模板字符串）也支持，靠 strings 的 close 自动跨行 */
}

export interface TextSearchOptions {
  /** 包含的文件 glob，数组（workspace.findFiles 支持数组） */
  include: string[];
  /** 排除的 glob，数组 */
  exclude?: string[];
  query: string;
  isRegex?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /**
   * 是否忽略注释。默认：提供了 commentSyntax 时为 true，否则 false。
   * 只忽略“注释”，字符串内容仍然参与匹配。
   */
  ignoreComments?: boolean;
  commentSyntax?: CommentSyntax;
  maxResults?: number;
  maxFileSize?: number;
  maxFiles?: number;
  token?: vscode.CancellationToken;
}

export interface TextSearchMatch {
  uri: vscode.Uri;
  /** 0-based 行 */
  line: number;
  /** 0-based 列 */
  column: number;
  endColumn: number;
  /** 原始行内容（未遮罩） */
  lineText: string;
  /** 命中的文本 */
  matchedText: string;
}

interface ScanState {
  blockEnd: string | null;
  stringEnd: string | null;
  stringEscape: boolean;
}

const DEFAULT_MAX_RESULTS = 500;
const DEFAULT_MAX_FILE_SIZE = 1024 * 1024;
const DEFAULT_MAX_FILES = 2000;
const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 生成一行里“代码部分”的遮罩版本（注释字符替换成空格，长度不变） */
export function maskComments(
  line: string,
  syntax: CommentSyntax | undefined,
  state: ScanState,
): string {
  if (!syntax) {
    return line;
  }

  const chars = line.split('');
  const maskRange = (start: number, end: number): void => {
    for (let index = start; index < end && index < chars.length; index += 1) {
      chars[index] = ' ';
    }
  };

  let index = 0;
  while (index < line.length) {
    // 跨行块注释
    if (state.blockEnd) {
      const closeAt = line.indexOf(state.blockEnd, index);
      const end = closeAt >= 0 ? closeAt + state.blockEnd.length : line.length;
      maskRange(index, end);
      index = end;
      if (closeAt >= 0) {
        state.blockEnd = null;
      }
      continue;
    }

    // 跨行字符串：内容保留，只跳过注释识别
    if (state.stringEnd) {
      let cursor = index;
      let closed = false;
      while (cursor < line.length) {
        if (state.stringEscape && line[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (line.startsWith(state.stringEnd, cursor)) {
          cursor += state.stringEnd.length;
          state.stringEnd = null;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (closed) {
        index = cursor;
        continue;
      }
      index = line.length;
      continue;
    }

    // 字符串开始（优先于注释，避免 "//" 被当行注释）
    const stringStart = syntax.strings?.find((string) => line.startsWith(string.open, index));
    if (stringStart) {
      state.stringEnd = stringStart.close;
      state.stringEscape = stringStart.escape !== false;
      index += stringStart.open.length;
      continue;
    }

    // 行注释
    const lineComment = syntax.lineComments?.find((prefix) => line.startsWith(prefix, index));
    if (lineComment) {
      maskRange(index, line.length);
      break;
    }

    // 块注释
    const blockComment = syntax.blockComments?.find(([open]) => line.startsWith(open, index));
    if (blockComment) {
      const [open, close] = blockComment;
      const closeAt = line.indexOf(close, index + open.length);
      const end = closeAt >= 0 ? closeAt + close.length : line.length;
      maskRange(index, end);
      index = end;
      if (closeAt < 0) {
        state.blockEnd = close;
      }
      continue;
    }

    index += 1;
  }

  return chars.join('');
}

function isBinary(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8000);
  for (let index = 0; index < limit; index += 1) {
    const byte = bytes[index] ?? 0;
    if (byte === 0) {
      return true;
    }
  }
  return false;
}

/** findFiles 的 include 只接受单个 glob；数组时逐条查再合并去重 */
async function findWorkspaceFiles(
  include: string[],
  exclude: string[] | undefined,
  maxFiles: number,
  token: vscode.CancellationToken | undefined,
): Promise<vscode.Uri[]> {
  const excludeGlob =
    exclude && exclude.length > 0
      ? exclude.length === 1
        ? exclude[0]
        : `{${exclude.join(',')}}`
      : null;

  const seen = new Set<string>();
  const out: vscode.Uri[] = [];
  for (const pattern of include) {
    let found: vscode.Uri[] = [];
    try {
      found = await vscode.workspace.findFiles(pattern, excludeGlob, maxFiles, token);
    } catch {
      found = [];
    }
    for (const uri of found) {
      const key = uri.toString();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      out.push(uri);
      if (out.length >= maxFiles) {
        return out;
      }
    }
  }
  return out;
}

/**
 * 全文搜索：workspace.findFiles 找文件 → workspace.fs 读 → 逐行匹配。
 *
 * 支持 include/exclude 数组、可选注释语法（一边搜一边忽略注释）、
 * 大小写/正则/整词/上限/取消。
 */
export async function searchText(options: TextSearchOptions): Promise<TextSearchMatch[]> {
  const query = String(options.query ?? '');
  if (!query) {
    return [];
  }
  if (!Array.isArray(options.include) || options.include.length === 0) {
    return [];
  }

  const maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS;
  const maxFileSize = options.maxFileSize ?? DEFAULT_MAX_FILE_SIZE;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const ignoreComments = options.ignoreComments ?? Boolean(options.commentSyntax);

  const files = await findWorkspaceFiles(
    options.include,
    options.exclude,
    maxFiles,
    options.token,
  );
  if (files.length === 0) {
    return [];
  }

  let source = query;
  if (!options.isRegex) {
    source = escapeRegExp(query);
  }
  if (options.wholeWord) {
    source = `\\b(?:${source})\\b`;
  }
  let pattern: RegExp;
  try {
    pattern = new RegExp(source, options.caseSensitive ? 'g' : 'gi');
  } catch {
    return [];
  }

  const results: TextSearchMatch[] = [];
  const queue = [...files];
  let stopped = false;

  const scanFile = async (uri: vscode.Uri): Promise<void> => {
    let stat: vscode.FileStat;
    try {
      stat = await vscode.workspace.fs.stat(uri);
    } catch {
      return;
    }
    if (stat.size > maxFileSize) {
      return;
    }

    let bytes: Uint8Array;
    try {
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch {
      return;
    }
    if (isBinary(bytes)) {
      return;
    }

    const text = TEXT_DECODER.decode(bytes);
    const lines = text.split(/\r?\n/);
    const state: ScanState = { blockEnd: null, stringEnd: null, stringEscape: true };

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      if (stopped || options.token?.isCancellationRequested) {
        return;
      }
      const lineText = lines[lineIndex] ?? '';
      const searchable = ignoreComments ? maskComments(lineText, options.commentSyntax, state) : lineText;

      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(searchable)) !== null) {
        if (!match[0]) {
          pattern.lastIndex += 1;
          continue;
        }
        results.push({
          uri,
          line: lineIndex,
          column: match.index,
          endColumn: match.index + match[0].length,
          lineText,
          matchedText: match[0],
        });
        if (results.length >= maxResults) {
          stopped = true;
          return;
        }
      }
    }
  };

  const worker = async (): Promise<void> => {
    while (!stopped) {
      if (options.token?.isCancellationRequested) {
        return;
      }
      const uri = queue.shift();
      if (!uri) {
        return;
      }
      await scanFile(uri);
    }
  };

  const workers = Array.from({ length: Math.min(8, files.length) }, () => worker());
  await Promise.all(workers);

  results.sort(
    (a, b) =>
      a.uri.toString().localeCompare(b.uri.toString()) ||
      a.line - b.line ||
      a.column - b.column,
  );
  return results.slice(0, maxResults);
}

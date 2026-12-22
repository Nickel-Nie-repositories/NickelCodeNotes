import {
  DEFAULT_BOUNDARY_PROFILE,
  findBlocks,
  type BoundaryProfile,
} from './boundary';

/**
 * 作用域分类兼容层。
 *
 * 结构块扫描已合并到 boundary.ts；这里只负责把块头文本分类成
 * function/method/class/...，供既有的单行分析使用。
 * 不再接受 classify 回调，也不再自己扫描花括号。
 */

export type ScopeKind =
  | 'function'
  | 'method'
  | 'class'
  | 'interface'
  | 'struct'
  | 'union'
  | 'enum'
  | 'namespace'
  | 'module'
  | 'trait'
  | 'object'
  | 'block'
  | 'unknown';

export interface EnclosingScope {
  kind: ScopeKind;
  name?: string;
  /** 声明/函数头的首行（多行签名时取最早一行，0-based） */
  headerLine: number;
  /** 开括号 { 所在行（0-based） */
  openLine: number;
  /** 开括号所在列（0-based） */
  openColumn: number;
  /** 用于分类的头部文本（可能由多行拼接） */
  headerText: string;
}

export interface ScopeFindOptions {
  /** 与词法层共用的 profile；不传时使用 C 系默认 profile */
  profile?: BoundaryProfile;
  /** 头部向上回看多少行（多行签名/换行大括号） */
  maxHeaderLookback?: number;
}

const DEFAULTS = {
  maxHeaderLookback: 5,
};

const CONTAINER_KINDS = new Set<ScopeKind>([
  'class',
  'interface',
  'struct',
  'union',
  'enum',
  'trait',
  'object',
]);

const CONTAINER_HEADER_RE =
  /^(?:(?:typedef|template|export|default|abstract|final|sealed|public|private|protected|static|inner|partial|readonly|data)\s+)*(class|struct|interface|enum|union|namespace|module|trait|object)\b/;

const CONTROL_RE =
  /^(?:else\s+)?(if|for|while|switch|catch|else|do|try|finally|lock|synchronized|using|with|unsafe|checked|unchecked)\b/;

interface RawScope {
  kind: ScopeKind;
  name?: string;
  headerLine: number;
  openLine: number;
  openColumn: number;
  headerText: string;
}

/** 读取指定 0-based 行；不拆分整篇文档。 */
function lineAtText(text: string, lineIndex: number): string | null {
  if (lineIndex < 0) {
    return null;
  }
  let start = 0;
  for (let index = 0; index < lineIndex; index += 1) {
    const newline = text.indexOf('\n', start);
    if (newline < 0) {
      return null;
    }
    start = newline + 1;
  }
  const newline = text.indexOf('\n', start);
  let line = text.slice(start, newline < 0 ? text.length : newline);
  if (line.endsWith('\r')) {
    line = line.slice(0, -1);
  }
  return line;
}

function resolveHeader(
  text: string,
  lineIndex: number,
  column: number,
  maxLookback: number,
): { text: string; line: number } {
  const current = (lineAtText(text, lineIndex) ?? '').slice(0, column).trim();
  const parts: Array<{ line: number; text: string }> = [];
  if (current) {
    parts.push({ line: lineIndex, text: current });
  }

  const needsLookback = !current || /^[)\]]+$/.test(current);
  if (needsLookback) {
    for (let index = lineIndex - 1; index >= 0 && parts.length < maxLookback; index -= 1) {
      const line = (lineAtText(text, index) ?? '').trim();
      if (!line) {
        continue;
      }
      // 前一行已经带有花括号，说明它是上一层的代码，不是当前 { 的头部
      if (line.includes('{') || line.includes('}')) {
        break;
      }
      parts.unshift({ line: index, text: line });
      if (line.includes('(') || CONTAINER_HEADER_RE.test(line)) {
        break;
      }
    }
  }

  if (parts.length === 0) {
    return { text: '', line: lineIndex };
  }
  return {
    text: parts.map((part) => part.text).join(' ').trim(),
    line: parts[0]!.line,
  };
}

function classifyScope(headerText: string, stack: RawScope[]): ScopeKind {
  const text = headerText.trim();
  if (!text) {
    return 'block';
  }

  if (CONTROL_RE.test(text)) {
    return 'block';
  }

  // 函数/方法必须放在容器判断之前：
  // struct Point make_point(int x, int y) { ... } 的头部以 struct 开头，
  // 但它定义的是函数，不是 struct 作用域。
  const parenIndex = text.indexOf('(');
  const beforeParen = parenIndex >= 0 ? text.slice(0, parenIndex).trim() : '';
  const looksLikeFunction =
    parenIndex >= 0 &&
    text.includes(')') &&
    /[A-Za-z_$][\w$]*$/.test(beforeParen) &&
    !/(?:__attribute__|__declspec|alignas)\s*$/.test(beforeParen);

  if (looksLikeFunction) {
    const top = stack[stack.length - 1];
    if (top && CONTAINER_KINDS.has(top.kind)) {
      return 'method';
    }
    return 'function';
  }

  const container = text.match(CONTAINER_HEADER_RE);
  if (container) {
    return container[1] as ScopeKind;
  }

  return 'block';
}

function extractName(headerText: string, kind: ScopeKind): string | undefined {
  const text = headerText.trim();

  if (kind === 'function' || kind === 'method') {
    const fn = text.match(
      /([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?:final\s*)?(?:->\s*[^=]+)?$/,
    );
    if (fn) {
      return fn[1];
    }
  }

  const container = text.match(
    /^(?:(?:typedef|template|export|default|abstract|final|sealed|public|private|protected|static|inner|partial|readonly|data)\s+)*(?:class|struct|interface|enum|union|namespace|module|trait|object)\s+([A-Za-z_$][\w$]*)/,
  );
  if (container) {
    return container[1];
  }

  return undefined;
}

function toEnclosingScope(scope: RawScope): EnclosingScope {
  return {
    kind: scope.kind,
    name: scope.name,
    headerLine: scope.headerLine,
    openLine: scope.openLine,
    openColumn: scope.openColumn,
    headerText: scope.headerText,
  };
}

/**
 * 返回 targetLine 所在的作用域链（外 → 内）。
 * targetLine 是 0-based；targetLine 本身的 `{` 不计入。
 */
export function findEnclosingScopes(
  documentText: string,
  targetLine: number,
  options: ScopeFindOptions = {},
): EnclosingScope[] {
  if (targetLine <= 0 || lineAtText(documentText, targetLine) === null) {
    return [];
  }

  const profile = options.profile ?? DEFAULT_BOUNDARY_PROFILE;
  const maxLookback = options.maxHeaderLookback ?? DEFAULTS.maxHeaderLookback;
  const blocks = findBlocks(
    documentText,
    { path: '', line: targetLine + 1, column: 1 },
    profile,
  );
  const stack: RawScope[] = [];

  for (const block of blocks) {
    const openLine = block.open.line - 1;
    const openColumn = block.open.column - 1;
    const header = resolveHeader(documentText, openLine, openColumn, maxLookback);
    const kind = classifyScope(header.text, stack);
    stack.push({
      kind,
      name: extractName(header.text, kind),
      headerLine: header.line,
      openLine,
      openColumn,
      headerText: header.text,
    });
  }

  return stack.map(toEnclosingScope);
}

/** 最近一层作用域；没有则 undefined */
export function findNearestScope(
  documentText: string,
  targetLine: number,
  options: ScopeFindOptions = {},
): EnclosingScope | undefined {
  const scopes = findEnclosingScopes(documentText, targetLine, options);
  return scopes[scopes.length - 1];
}

/** 是否为“容器”作用域（类/结构体/接口/枚举等） */
export function isContainerScope(kind: ScopeKind): boolean {
  return CONTAINER_KINDS.has(kind);
}

/** 作用域链里是否有函数/方法 */
export function hasFunctionScope(scopes: EnclosingScope[]): boolean {
  return scopes.some((scope) => scope.kind === 'function' || scope.kind === 'method');
}

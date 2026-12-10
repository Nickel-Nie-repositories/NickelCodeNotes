/**
 * 找“这一行属于哪个外层作用域”。
 *
 * 输入整篇文档 + 行号，输出从外到内的作用域链：
 * - 函数/方法（函数头行号）
 * - 类/结构体/接口/枚举/命名空间/模块
 * - 匿名块/控制块（if/for/while/switch/catch…）
 *
 * 用途：区分 function/method、field/local variable、顶层/成员等。
 *
 * 只处理 C 系花括号；Python 这类缩进作用域需要语言层另行实现。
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
  /** 声明/函数头的首行（多行签名时取最早一行） */
  headerLine: number;
  /** 开括号 { 所在行 */
  openLine: number;
  /** 开括号所在列 */
  openColumn: number;
  /** 用于分类的头部文本（可能由多行拼接） */
  headerText: string;
}

export interface ScopeFindOptions {
  lineComments?: readonly string[];
  blockComments?: readonly (readonly [string, string])[];
  strings?: readonly { open: string; close: string; escape?: boolean }[];
  /** 头部向上回看多少行（多行签名/换行大括号） */
  maxHeaderLookback?: number;
  /** 自定义分类；不传用内置启发式 */
  classify?: (headerText: string, stack: EnclosingScope[]) => ScopeKind;
}

const DEFAULTS = {
  lineComments: ['//'],
  blockComments: [['/*', '*/']] as ReadonlyArray<readonly [string, string]>,
  strings: [
    { open: '"', close: '"', escape: true },
    { open: "'", close: "'", escape: true },
    { open: '`', close: '`', escape: true },
  ],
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

interface ScanState {
  blockEnd: string | null;
  stringEnd: { close: string; escape: boolean } | null;
}

interface RawScope {
  kind: ScopeKind;
  name?: string;
  headerLine: number;
  openLine: number;
  openColumn: number;
  headerText: string;
}

/** 扫描一行代码中的花括号，跳过注释和字符串 */
function scanLine(
  line: string,
  state: ScanState,
  options: ScopeFindOptions,
  onBrace: (char: '{' | '}', column: number) => void,
): void {
  const lineComments = options.lineComments ?? DEFAULTS.lineComments;
  const blockComments = options.blockComments ?? DEFAULTS.blockComments;
  const strings = options.strings ?? DEFAULTS.strings;

  let index = 0;
  while (index < line.length) {
    const rest = line.slice(index);

    if (state.stringEnd) {
      const string = state.stringEnd;
      let closed = false;
      while (index < line.length) {
        if (string.escape && line[index] === '\\') {
          index += 2;
          continue;
        }
        if (line.startsWith(string.close, index)) {
          index += string.close.length;
          state.stringEnd = null;
          closed = true;
          break;
        }
        index += 1;
      }
      if (!closed) {
        return;
      }
      continue;
    }

    if (state.blockEnd) {
      const closeAt = line.indexOf(state.blockEnd, index);
      if (closeAt < 0) {
        return;
      }
      index = closeAt + state.blockEnd.length;
      state.blockEnd = null;
      continue;
    }

    const lineComment = lineComments.find((prefix) => rest.startsWith(prefix));
    if (lineComment) {
      return;
    }

    const blockComment = blockComments.find(([open]) => rest.startsWith(open));
    if (blockComment) {
      const [open, close] = blockComment;
      const closeAt = line.indexOf(close, index + open.length);
      if (closeAt < 0) {
        state.blockEnd = close;
        return;
      }
      index = closeAt + close.length;
      continue;
    }

    const stringStart = strings.find((string) => rest.startsWith(string.open));
    if (stringStart) {
      const escape = stringStart.escape !== false;
      let cursor = index + stringStart.open.length;
      let closed = false;
      while (cursor < line.length) {
        if (escape && line[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (line.startsWith(stringStart.close, cursor)) {
          cursor += stringStart.close.length;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (!closed) {
        state.stringEnd = { close: stringStart.close, escape };
        return;
      }
      index = cursor;
      continue;
    }

    const char = line[index];
    if (char === '{' || char === '}') {
      onBrace(char, index);
    }
    index += 1;
  }
}

function resolveHeader(
  lines: string[],
  lineIndex: number,
  column: number,
  maxLookback: number,
): { text: string; line: number } {
  const current = (lines[lineIndex] ?? '').slice(0, column).trim();
  const parts: Array<{ line: number; text: string }> = [];
  if (current) {
    parts.push({ line: lineIndex, text: current });
  }

  const needsLookback = !current || /^[)\]]+$/.test(current);
  if (needsLookback) {
    for (let index = lineIndex - 1; index >= 0 && parts.length < maxLookback; index -= 1) {
      const text = (lines[index] ?? '').trim();
      if (!text) {
        continue;
      }
      // 前一行已经带有花括号，说明它是上一层的代码，不是当前 { 的头部
      if (text.includes('{') || text.includes('}')) {
        break;
      }
      parts.unshift({ line: index, text });
      if (text.includes('(') || CONTAINER_HEADER_RE.test(text)) {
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

function classifyScope(
  headerText: string,
  stack: RawScope[],
  custom?: (headerText: string, stack: EnclosingScope[]) => ScopeKind,
): ScopeKind {
  if (custom) {
    return custom(headerText, stack.map(toEnclosingScope));
  }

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
 * targetLine 本身的花括号不计入（该行视为头部/当前行）。
 */
export function findEnclosingScopes(
  documentText: string,
  targetLine: number,
  options: ScopeFindOptions = {},
): EnclosingScope[] {
  const lines = documentText.split(/\r?\n/);
  if (targetLine <= 0 || targetLine >= lines.length) {
    return [];
  }

  const maxLookback = options.maxHeaderLookback ?? DEFAULTS.maxHeaderLookback;
  const stack: RawScope[] = [];
  const state: ScanState = { blockEnd: null, stringEnd: null };

  for (let lineIndex = 0; lineIndex < targetLine; lineIndex += 1) {
    const line = lines[lineIndex] ?? '';
    scanLine(line, state, options, (char, column) => {
      if (char === '{') {
        const header = resolveHeader(lines, lineIndex, column, maxLookback);
        const kind = classifyScope(header.text, stack, options.classify);
        stack.push({
          kind,
          name: extractName(header.text, kind),
          headerLine: header.line,
          openLine: lineIndex,
          openColumn: column,
          headerText: header.text,
        });
      } else if (char === '}') {
        stack.pop();
      }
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

import { CONFIDENCE } from '../confidence';
import type { Node, TokenNode } from '../nodes';
import type { RefSink } from '../refs';
import type { AnalyzedLineRef } from '../types';

/**
 * C 预处理指令分析（L3/预处理层，不属于以符号为中心的 L2）。
 *
 * 覆盖：
 * - #include <...> / "..." → import ref，kind=file
 * - #define NAME / #define NAME(...) → macro 声明
 *
 * 不覆盖宏展开、条件编译分支选择；这些需要后续预处理上下文。
 */

export function isCPreprocessorLine(nodes: Node[]): boolean {
  const first = nodes[0];
  return Boolean(first && first.kind === 'token' && first.token.value === '#');
}

function tokenAt(nodes: Node[], index: number): TokenNode | undefined {
  const node = nodes[index];
  return node?.kind === 'token' ? node : undefined;
}

/** 把 < ... > 之间的 token 拼成头文件名；返回名称和跨度 */
function includeHeaderFromAngle(
  nodes: Node[],
  startIndex: number,
): { name: string; start: number; end: number } | null {
  const open = tokenAt(nodes, startIndex);
  if (!open || open.token.value !== '<') {
    return null;
  }
  const parts: string[] = [];
  let first: TokenNode | undefined;
  let last: TokenNode | undefined;
  for (let index = startIndex + 1; index < nodes.length; index += 1) {
    const token = tokenAt(nodes, index);
    if (!token) {
      continue;
    }
    if (token.token.value === '>') {
      if (parts.length === 0) {
        return null;
      }
      return {
        name: parts.join(''),
        start: first!.start,
        end: last!.end,
      };
    }
    first ??= token;
    last = token;
    parts.push(token.token.value);
  }
  return null;
}

export function analyzeCPreprocessor(nodes: Node[], sink: RefSink): void {
  const hash = tokenAt(nodes, 0);
  if (!hash || hash.token.value !== '#') {
    return;
  }
  const directive = tokenAt(nodes, 1);
  if (!directive || (directive.token.kind !== 'identifier' && directive.token.kind !== 'keyword')) {
    return;
  }

  if (directive.token.value === 'include') {
    const angle = includeHeaderFromAngle(nodes, 2);
    if (angle) {
      const ref: AnalyzedLineRef = {
        name: angle.name,
        kind: 'file',
        refType: 'import',
        start: angle.start,
        end: angle.end,
        source: 'syntax',
        confidence: CONFIDENCE.structure,
      };
      sink.emit(ref);
      return;
    }

    const quoted = tokenAt(nodes, 2);
    if (quoted?.token.kind === 'string') {
      const raw = quoted.token.value;
      const name = raw.replace(/^["']|["']$/g, '');
      sink.emit({
        name,
        kind: 'file',
        refType: 'import',
        start: quoted.start,
        end: quoted.end,
        source: 'syntax',
        confidence: CONFIDENCE.structure,
      });
    }
    return;
  }

  if (directive.token.value === 'define') {
    const name = tokenAt(nodes, 2);
    if (name?.token.kind === 'identifier') {
      sink.emitDeclaration(name, 'macro', CONFIDENCE.structure);
    }
  }
}

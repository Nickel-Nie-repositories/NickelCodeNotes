import type { Node, TokenNode } from '../nodes';
import type { RefSink } from '../refs';
import { analyzeCDeclaration } from './c.declaration';

/**
 * C++ 的声明入口：先做 C++ 词法归一化，再复用 C 的声明解析。
 *
 * 归一化只做 C++ 语法到 C 子集的映射，不改 C 解析器本身：
 * - constexpr → const（常量语义）
 * - virtual / explicit / friend / consteval / constinit → 去掉
 * - 引用 & → 指针 *（C 声明符）
 * - std::string / geometry::Vec2 → 去掉命名空间前缀，保留最后名字
 *
 * 构造函数/析构函数、class/template 头部由 cpp.analyze 单独处理。
 */

export interface CppDeclarationContext {
  field?: boolean;
  parameter?: boolean;
  typedef?: boolean;
  typeKind?: (name: string) => string | undefined;
  analyzeExpression?: (nodes: Node[], sink: RefSink) => void;
}

function cloneToken(token: TokenNode['token'], value: string): TokenNode {
  return {
    id: `${token.start}-${token.end}-${value}`,
    kind: 'token',
    start: token.start,
    end: token.end,
    token: { ...token, value },
  };
}

const DROP_SPECIFIERS = new Set([
  'virtual', 'explicit', 'friend', 'consteval', 'constinit',
]);

function normalizeNodes(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!node) {
      continue;
    }
    if (node.kind === 'group') {
      out.push({ ...node, children: normalizeNodes(node.children) });
      continue;
    }
    if (node.kind !== 'token') {
      out.push(node);
      continue;
    }

    const token = node.token;
    if (token.kind === 'keyword' && DROP_SPECIFIERS.has(token.value)) {
      continue;
    }
    if (token.kind === 'keyword' && token.value === 'constexpr') {
      out.push(cloneToken(token, 'const'));
      continue;
    }
    if (token.kind === 'operator' && token.value === '&') {
      out.push(cloneToken(token, '*'));
      continue;
    }
    // std::string → string；保留最后一段（支持 a::b::C）
    if (token.kind === 'identifier') {
      let cursor = index;
      let finalNode: TokenNode = node;
      let nextNode = nodes[cursor + 1];
      let afterNode = nodes[cursor + 2];
      while (
        nextNode?.kind === 'token' &&
        nextNode.token.value === '::' &&
        afterNode?.kind === 'token' &&
        afterNode.token.kind === 'identifier'
      ) {
        finalNode = afterNode;
        cursor += 2;
        nextNode = nodes[cursor + 1];
        afterNode = nodes[cursor + 2];
      }
      if (cursor !== index) {
        out.push(finalNode);
        index = cursor;
        continue;
      }
    }
    out.push(node);
  }
  return out;
}

export function analyzeCppDeclaration(
  nodes: Node[],
  sink: RefSink,
  context: CppDeclarationContext = {},
): void {
  analyzeCDeclaration(normalizeNodes(nodes), sink, context as never);
}

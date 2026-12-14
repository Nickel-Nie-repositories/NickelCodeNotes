import type { Node, TokenNode } from '../nodes';

/**
 * 语法视图：原始节点序列的一个只读投影。
 *
 * 有些语法上下文需要把 > > 之类的复合 token 按逻辑 token 读取
 * （最典型的是嵌套泛型 A<B<C>>）。这里不改原始 token 流，只生成
 * 视图以及"视图下标 → 原序列下标"的映射；没有独立 Cursor 对象。
 */
export interface NodeView {
  /** 视图中实际参与解析的节点 */
  nodes: Node[];
  /** origin[i] = nodes[i] 来自原序列的哪个下标 */
  origin: number[];
  /** 原序列长度，也是视图末尾对应的下一个原下标 */
  originalLength: number;
}

export type NodeSplitter = (node: TokenNode) => Node[] | null;

/** 给序列套一个拆分器；拆分器返回 null 表示此节点保持原样 */
export function createNodeView(nodes: Node[], splitter?: NodeSplitter): NodeView {
  if (!splitter) {
    return {
      nodes: [...nodes],
      origin: nodes.map((_, index) => index),
      originalLength: nodes.length,
    };
  }

  const out: Node[] = [];
  const origin: number[] = [];
  nodes.forEach((node, index) => {
    const pieces = node.kind === 'token' ? splitter(node) : null;
    if (pieces && pieces.length > 0) {
      for (const piece of pieces) {
        out.push(piece);
        origin.push(index);
      }
      return;
    }
    out.push(node);
    origin.push(index);
  });
  return { nodes: out, origin, originalLength: nodes.length };
}

/**
 * 把一个完全由 unit 重复组成的 token 拆成多个 token。
 * 例：splitTokenRuns(token('>>'), '>') → ['>', '>']。
 * 不是整段重复时返回 null，让 token 保持原样。
 */
export function splitTokenRuns(node: TokenNode, unit: string): TokenNode[] | null {
  const value = node.token.value;
  if (unit.length === 0 || value.length <= unit.length || value.length % unit.length !== 0) {
    return null;
  }
  for (let offset = 0; offset < value.length; offset += unit.length) {
    if (value.slice(offset, offset + unit.length) !== unit) {
      return null;
    }
  }

  const pieces: TokenNode[] = [];
  const count = value.length / unit.length;
  for (let offset = 0; offset < count; offset += 1) {
    const start = node.token.start + offset * unit.length;
    const end = start + unit.length;
    pieces.push({
      ...node,
      id: `${node.id}-${offset}`,
      start,
      end,
      token: { ...node.token, value: unit, start, end },
    });
  }
  return pieces;
}

/** 原序列下标 → 视图中第一个从该原下标开始的节点 */
export function viewStart(view: NodeView, originalIndex: number): number {
  let low = 0;
  let high = view.origin.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((view.origin[mid] ?? 0) < originalIndex) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

/**
 * 视图下标 → 原序列中"第一个尚未被完整消费的原节点下标"。
 * 如果停在某个被拆分 token 的中间，会返回该原 token 的下标（表示它未消费完）。
 */
export function viewNext(view: NodeView, normalizedNext: number): number {
  if (normalizedNext >= view.nodes.length) {
    return view.originalLength;
  }
  return view.origin[normalizedNext] ?? view.originalLength;
}

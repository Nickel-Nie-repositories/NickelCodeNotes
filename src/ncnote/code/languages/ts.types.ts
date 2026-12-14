import type { PrattContext, PrattNode, PrattResult } from '../pratt';
import type { Node } from '../nodes';
import { createNodeView, splitTokenRuns, viewNext, viewStart, type NodeView } from '../syntax/nodeView';

/**
 * TypeScript 类型表达式 parser。
 *
 * 类型表达式是 TS 特有的，不复用值表达式操作符表：
 * - 条件类型 / union / intersection / prefix / postfix / primary 单独实现；
 * - 泛型类型实参在这里解析；
 * - >> / >>> 只在类型视图中拆成多个 >，不影响全局 lexer 和原始节点。
 */

type TypeStream = NodeView;

/** 类型上下文的只读视图：把连续的 > 拆成逻辑上的单个 > */
function createTypeStream(nodes: Node[]): TypeStream {
  return createNodeView(nodes, (node) => splitTokenRuns(node, '>'));
}

function tokenValue(node: Node | undefined): string | null {
  return node && node.kind === 'token' ? node.token.value : null;
}

function tokenKind(node: Node | undefined): string | null {
  return node && node.kind === 'token' ? node.token.kind : null;
}

function isGroup(node: Node | undefined, open: string): node is Extract<Node, { kind: 'group' }> {
  return Boolean(node && node.kind === 'group' && node.open.value === open);
}

function makeType(
  ctx: PrattContext,
  kind: string,
  start: number,
  end: number,
  children: PrattNode[],
  value?: string,
): PrattNode {
  return {
    id: ctx.nextId(),
    kind,
    start,
    end,
    value,
    children,
  };
}

function parseTypeArguments(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): { types: PrattNode[]; next: number } | null {
  if (tokenValue(stream.nodes[index]) !== '<') {
    return null;
  }
  const types: PrattNode[] = [];
  let cursor = index + 1;
  if (tokenValue(stream.nodes[cursor]) === '>') {
    return null;
  }
  while (cursor < stream.nodes.length) {
    const type = parseTypeInternal(stream, cursor, ctx);
    if (!type) {
      return null;
    }
    types.push(type.value);
    cursor = type.next;
    if (tokenValue(stream.nodes[cursor]) === ',') {
      cursor += 1;
      continue;
    }
    if (tokenValue(stream.nodes[cursor]) === '>') {
      return { types, next: cursor + 1 };
    }
    return null;
  }
  return null;
}

function parsePrimary(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  const node = stream.nodes[index];
  if (!node) {
    return null;
  }

  if (node.kind === 'token') {
    if (node.token.value === 'import') {
      const group = stream.nodes[index + 1];
      if (isGroup(group, '(')) {
        return {
          value: makeType(ctx, 'type', node.start, group.end, [], 'import'),
          next: index + 2,
        };
      }
    }
    if (
      node.token.kind === 'identifier' ||
      node.token.kind === 'keyword' ||
      node.token.kind === 'number' ||
      node.token.kind === 'string'
    ) {
      let cursor = index + 1;
      let end = node.end;
      while (
        tokenValue(stream.nodes[cursor]) === '.' &&
        (tokenKind(stream.nodes[cursor + 1]) === 'identifier' ||
          tokenKind(stream.nodes[cursor + 1]) === 'keyword')
      ) {
        end = stream.nodes[cursor + 1]!.end;
        cursor += 2;
      }
      return {
        value: makeType(ctx, 'type', node.start, end, [], node.token.value),
        next: cursor,
      };
    }
    return null;
  }

  if (node.kind === 'group') {
    if (node.open.value === '(') {
      const after = stream.nodes[index + 1];
      if (tokenValue(after) === '=>') {
        const result = parseTypeInternal(stream, index + 2, ctx);
        if (!result) {
          return null;
        }
        return {
          value: makeType(
            ctx,
            'function-type',
            node.start,
            result.value.end,
            [result.value],
            '=>',
          ),
          next: result.next,
        };
      }
      if (node.children.length > 0) {
        const innerStream = createTypeStream(node.children);
        const inner = parseTypeInternal(innerStream, 0, ctx);
        if (inner && viewNext(innerStream, inner.next) === node.children.length) {
          return {
            value: makeType(ctx, 'type', node.start, node.end, [inner.value], '()'),
            next: index + 1,
          };
        }
      }
      return {
        value: makeType(ctx, 'type', node.start, node.end, [], '()'),
        next: index + 1,
      };
    }
    if (node.open.value === '[' || node.open.value === '{') {
      return {
        value: makeType(
          ctx,
          'type',
          node.start,
          node.end,
          [],
          node.open.value === '[' ? 'tuple' : 'object',
        ),
        next: index + 1,
      };
    }
  }

  return null;
}

function parsePostfix(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  let current: PrattResult | null = parsePrimary(stream, index, ctx);
  if (!current) {
    return null;
  }

  while (true) {
    const node: Node | undefined = stream.nodes[current.next];
    if (tokenValue(node) === '<') {
      const args = parseTypeArguments(stream, current.next, ctx);
      if (!args) {
        return null;
      }
      current = {
        value: makeType(
          ctx,
          'type',
          current.value.start,
          stream.nodes[args.next - 1]?.end ?? current.value.end,
          [current.value, ...args.types],
          'generic',
        ),
        next: args.next,
      };
      continue;
    }
    if (isGroup(node, '[')) {
      if (node.children.length === 0) {
        current = {
          value: makeType(
            ctx,
            'type',
            current.value.start,
            node.end,
            [current.value],
            'array',
          ),
          next: current.next + 1,
        };
        continue;
      }
      const innerStream = createTypeStream(node.children);
      const inner = parseTypeInternal(innerStream, 0, ctx);
      if (!inner || viewNext(innerStream, inner.next) !== node.children.length) {
        return null;
      }
      current = {
        value: makeType(
          ctx,
          'type',
          current.value.start,
          node.end,
          [current.value, inner.value],
          'index',
        ),
        next: current.next + 1,
      };
      continue;
    }
    break;
  }

  return current;
}

function parseTypePrefix(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  const node = stream.nodes[index];
  const value = tokenValue(node);
  if (
    value === 'keyof' ||
    value === 'readonly' ||
    value === 'unique' ||
    value === 'new'
  ) {
    const operand = parseTypePrefix(stream, index + 1, ctx);
    if (!operand) {
      return null;
    }
    return {
      value: makeType(
        ctx,
        'type',
        node!.start,
        operand.value.end,
        [operand.value],
        value,
      ),
      next: operand.next,
    };
  }
  if (value === 'typeof') {
    const operand = ctx.parseExpression
      ? ctx.parseExpression(stream.nodes, index + 1, 0, ctx)
      : parsePrimary(stream, index + 1, ctx);
    if (!operand) {
      return null;
    }
    return {
      value: makeType(ctx, 'type', node!.start, operand.value.end, [operand.value], 'typeof'),
      next: operand.next,
    };
  }
  if (value === 'infer') {
    const name = stream.nodes[index + 1];
    if (!name || name.kind !== 'token' || name.token.kind !== 'identifier') {
      return null;
    }
    return {
      value: makeType(ctx, 'type', node!.start, name.end, [], `infer ${name.token.value}`),
      next: index + 2,
    };
  }
  return parsePostfix(stream, index, ctx);
}

function parseIntersection(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  let current = parseTypePrefix(stream, index, ctx);
  if (!current) {
    return null;
  }
  while (tokenValue(stream.nodes[current.next]) === '&') {
    const right = parseTypePrefix(stream, current.next + 1, ctx);
    if (!right) {
      return null;
    }
    current = {
      value: makeType(
        ctx,
        'type',
        current.value.start,
        right.value.end,
        [current.value, right.value],
        '&',
      ),
      next: right.next,
    };
  }
  return current;
}

function parseUnion(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  let current = parseIntersection(stream, index, ctx);
  if (!current) {
    return null;
  }
  while (tokenValue(stream.nodes[current.next]) === '|') {
    const right = parseIntersection(stream, current.next + 1, ctx);
    if (!right) {
      return null;
    }
    current = {
      value: makeType(
        ctx,
        'type',
        current.value.start,
        right.value.end,
        [current.value, right.value],
        '|',
      ),
      next: right.next,
    };
  }
  return current;
}

function parseTypeInternal(
  stream: TypeStream,
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  const base = parseUnion(stream, index, ctx);
  if (!base) {
    return null;
  }
  if (tokenValue(stream.nodes[base.next]) === 'extends') {
    const extension = parseUnion(stream, base.next + 1, ctx);
    if (!extension || tokenValue(stream.nodes[extension.next]) !== '?') {
      return null;
    }
    const trueType = parseTypeInternal(stream, extension.next + 1, ctx);
    if (!trueType || tokenValue(stream.nodes[trueType.next]) !== ':') {
      return null;
    }
    const falseType = parseTypeInternal(stream, trueType.next + 1, ctx);
    if (!falseType) {
      return null;
    }
    return {
      value: makeType(
        ctx,
        'type',
        base.value.start,
        falseType.value.end,
        [base.value, extension.value, trueType.value, falseType.value],
        'extends ? :',
      ),
      next: falseType.next,
    };
  }
  return base;
}

export function parseTypeScriptType(
  nodes: Node[],
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  const stream = createTypeStream(nodes);
  const start = viewStart(stream, index);
  if (start >= stream.nodes.length) {
    return null;
  }
  const result = parseTypeInternal(stream, start, ctx);
  if (!result) {
    return null;
  }
  return {
    value: result.value,
    next: viewNext(stream, result.next),
  };
}

export function tryParseTypeScriptTypeArguments(
  nodes: Node[],
  index: number,
  ctx: PrattContext,
): { types: PrattNode[]; next: number } | null {
  const stream = createTypeStream(nodes);
  const start = viewStart(stream, index);
  if (start >= stream.nodes.length) {
    return null;
  }
  const result = parseTypeArguments(stream, start, ctx);
  if (!result) {
    return null;
  }
  return {
    types: result.types,
    next: viewNext(stream, result.next),
  };
}

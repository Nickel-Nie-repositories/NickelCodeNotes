import type { GrammarExpressionParser, GrammarParseResult, GrammarAstNode } from '../grammarTypes';
import type { Node, TokenNode } from '../nodes';
import { createParseContext } from '../parseContext';
import {
  createPrattParser,
  type InfixOperator,
  type PostfixOperator,
  type PrattContext,
  type PrattNode,
  type PrattParser,
  type PrattPostfixHook,
  type PrattResult,
  type PrattTable,
  type PrefixOperator,
} from '../pratt';
import { parseTypeScriptType, tryParseTypeScriptTypeArguments } from './ts.types';

/** TS 语言层自己的操作符优先级表；核心 Pratt 不认识任何 TS 关键字 */
export const TS_OPERATOR_TABLE: PrattTable = {
  prefixes: [
    unaryPrefix(['!', '~', '+', '-', 'typeof', 'void', 'delete', 'await', 'yield']),
    { tokens: ['++', '--'], precedence: 15 },
    { tokens: ['new'], precedence: 16 },
  ],
  infixes: [
    { tokens: ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '**=', '&&=', '||=', '??='], precedence: 1, associativity: 'right' },
    ternaryOperator(),
    { tokens: ['??'], precedence: 3, associativity: 'left' },
    { tokens: ['||'], precedence: 4, associativity: 'left' },
    { tokens: ['&&'], precedence: 5, associativity: 'left' },
    { tokens: ['|'], precedence: 6, associativity: 'left' },
    { tokens: ['^'], precedence: 7, associativity: 'left' },
    { tokens: ['&'], precedence: 8, associativity: 'left' },
    { tokens: ['==', '!=', '===', '!=='], precedence: 9, associativity: 'left' },
    { tokens: ['<', '>', '<=', '>=', 'in', 'instanceof'], precedence: 10, associativity: 'left' },
    { tokens: ['as', 'satisfies'], precedence: 10, associativity: 'left', right: 'type' },
    { tokens: ['<<', '>>', '>>>'], precedence: 11, associativity: 'left' },
    { tokens: ['+', '-'], precedence: 12, associativity: 'left' },
    { tokens: ['*', '/', '%'], precedence: 13, associativity: 'left' },
    { tokens: ['**'], precedence: 14, associativity: 'right' },
  ],
  postfixes: [
    { tokens: ['!', '++', '--'], precedence: 16 },
    memberOperator('.'),
    optionalOperator('?.'),
    callOperator('('),
    indexOperator('['),
  ],
};

function unaryPrefix(tokens: string[]): PrefixOperator {
  return { tokens, precedence: 15 };
}

function ternaryOperator(): InfixOperator {
  return {
    tokens: ['?'],
    precedence: 2,
    associativity: 'left',
    parse: (left, operator, nodes, rhsIndex, ctx) => {
      const parseExpression = ctx.parseExpression;
      if (!parseExpression) {
        return null;
      }
      const consequent = parseExpression(nodes, rhsIndex, 0, ctx);
      if (!consequent) {
        return null;
      }
      const colon = nodes[consequent.next];
      if (!colon || colon.kind !== 'token' || colon.token.value !== ':') {
        return null;
      }
      const alternate = parseExpression(nodes, consequent.next + 1, 2, ctx);
      if (!alternate) {
        return null;
      }
      return {
        value: makeNode(
          ctx,
          'conditional',
          left.start,
          alternate.value.end,
          [left, consequent.value, alternate.value],
          '?:',
        ),
        next: alternate.next,
      };
    },
  };
}

function memberOperator(token: string): PostfixOperator {
  return {
    tokens: [token],
    precedence: 17,
    parse: (left, operator, nodes, afterIndex, ctx) => {
      const name = nodes[afterIndex];
      if (!name || name.kind !== 'token' || name.token.kind !== 'identifier') {
        return null;
      }
      return {
        value: makeNode(
          ctx,
          'member',
          left.start,
          name.end,
          [left],
          name.token.value,
        ),
        next: afterIndex + 1,
      };
    },
  };
}

function optionalOperator(token: string): PostfixOperator {
  return {
    tokens: [token],
    precedence: 17,
    parse: (left, operator, nodes, afterIndex, ctx) => {
      const next = nodes[afterIndex];
      if (!next) {
        return null;
      }
      if (next.kind === 'group' && next.open.value === '(') {
        const args = parseArguments(next.children, ctx);
        if (!args) {
          return null;
        }
        return {
          value: makeNode(
            ctx,
            'call',
            left.start,
            next.end,
            [left, ...args],
            undefined,
            '?.',
          ),
          next: afterIndex + 1,
        };
      }
      if (next.kind === 'group' && next.open.value === '[') {
        const inner = parseGroupExpression(next, ctx);
        if (!inner) {
          return null;
        }
        return {
          value: makeNode(
            ctx,
            'index',
            left.start,
            next.end,
            [left, inner.value],
            undefined,
            '?.',
          ),
          next: afterIndex + 1,
        };
      }
      if (next.kind === 'token' && next.token.kind === 'identifier') {
        return {
          value: makeNode(
            ctx,
            'member',
            left.start,
            next.end,
            [left],
            next.token.value,
            '?.',
          ),
          next: afterIndex + 1,
        };
      }
      return null;
    },
  };
}

function callOperator(token: string): PostfixOperator {
  return {
    tokens: [token],
    precedence: 17,
    parse: (left, operator, nodes, afterIndex, ctx) => {
      const group = nodes[afterIndex - 1];
      if (!group || group.kind !== 'group' || group.open.value !== '(') {
        return null;
      }
      const args = parseArguments(group.children, ctx);
      if (!args) {
        return null;
      }
      return {
        value: makeNode(
          ctx,
          'call',
          left.start,
          group.end,
          [left, ...args],
        ),
        next: afterIndex,
      };
    },
  };
}

function indexOperator(token: string): PostfixOperator {
  return {
    tokens: [token],
    precedence: 17,
    parse: (left, operator, nodes, afterIndex, ctx) => {
      const group = nodes[afterIndex - 1];
      if (!group || group.kind !== 'group' || group.open.value !== '[') {
        return null;
      }
      const inner = parseGroupExpression(group, ctx);
      if (!inner) {
        return null;
      }
      return {
        value: makeNode(ctx, 'index', left.start, group.end, [left, inner.value]),
        next: afterIndex,
      };
    },
  };
}

function parseGroupExpression(
  group: Extract<Node, { kind: 'group' }>,
  ctx: PrattContext,
): PrattResult | null {
  if (group.children.length === 0 || !ctx.parseExpression) {
    return null;
  }
  const inner = ctx.parseExpression(group.children, 0, 0, ctx);
  if (!inner || inner.next !== group.children.length) {
    return null;
  }
  return inner;
}

function parseArguments(children: Node[], ctx: PrattContext): ReturnType<() => PrattResult['value'][]> | null {
  if (children.length === 0) {
    return [];
  }
  if (!ctx.parseExpression) {
    return null;
  }
  const args: PrattResult['value'][] = [];
  let index = 0;
  while (index < children.length) {
    const arg = ctx.parseExpression(children, index, 0, ctx);
    if (!arg) {
      return null;
    }
    args.push(arg.value);
    index = arg.next;
    if (index >= children.length) {
      break;
    }
    const comma = children[index];
    if (!comma || comma.kind !== 'token' || comma.token.value !== ',') {
      return null;
    }
    index += 1;
  }
  return args;
}

function makeNode(
  ctx: PrattContext,
  kind: string,
  start: number,
  end: number,
  children: PrattResult['value'][],
  value?: string,
  operator?: string,
): PrattResult['value'] {
  return {
    id: ctx.nextId(),
    kind,
    start,
    end,
    value,
    operator,
    children,
  };
}

function parseTypeScriptAtom(
  nodes: Node[],
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  const node = nodes[index];
  if (!node) {
    return null;
  }
  if (node.kind === 'token') {
    if (
      node.token.kind === 'identifier' ||
      node.token.kind === 'number' ||
      node.token.kind === 'string' ||
      node.token.kind === 'keyword'
    ) {
      return {
        value: makeNode(
          ctx,
          node.token.kind === 'identifier' ? 'identifier' : 'literal',
          node.start,
          node.end,
          [],
          node.token.value,
        ),
        next: index + 1,
      };
    }
    return null;
  }
  if (node.kind === 'group') {
    if (node.open.value === '(') {
      const inner = parseGroupExpression(node, ctx);
      if (!inner) {
        return null;
      }
      return {
        value: makeNode(ctx, 'parenthesized', node.start, node.end, [inner.value]),
        next: index + 1,
      };
    }
    if (node.open.value === '[' || node.open.value === '{') {
      return {
        value: makeNode(
          ctx,
          'literal',
          node.start,
          node.end,
          [],
          node.open.value === '[' ? 'array' : 'object',
        ),
        next: index + 1,
      };
    }
  }
  return null;
}

const typeScriptPratt: PrattParser = createPrattParser({
  table: TS_OPERATOR_TABLE,
  parseAtom: parseTypeScriptAtom,
  tryParsePostfix: tryParseGenericCall,
});

function tryParseGenericCall(
  left: PrattNode,
  nodes: Node[],
  index: number,
  ctx: PrattContext,
): PrattResult | null {
  const node = nodes[index];
  if (!node || node.kind !== 'token' || node.token.value !== '<') {
    return null;
  }
  const typeArgs = tryParseTypeScriptTypeArguments(nodes, index, ctx);
  if (!typeArgs) {
    return null;
  }
  const group = nodes[typeArgs.next];
  if (!group || group.kind !== 'group' || group.open.value !== '(') {
    return null;
  }
  const args = parseArguments(group.children, ctx);
  if (!args) {
    return null;
  }
  const value = makeNode(
    ctx,
    'call',
    left.start,
    group.end,
    [left, ...args],
  );
  value.meta = { typeArguments: typeArgs.types };
  return { value, next: typeArgs.next + 1 };
}

/** 供正规文法 ExpressionPattern 使用；使用共享 ParseContext，不重建解析状态 */
export const typeScriptExpressionPattern: GrammarExpressionParser = (
  nodes,
  index,
  minBp,
  context,
): GrammarParseResult<GrammarAstNode> | null => {
  context.parseType ??= parseTypeScriptType;
  return typeScriptPratt.parse(nodes, index, context, { minBp });
};

export function parseTypeScriptExpression(
  nodes: Node[],
  index: number,
  detail: 0 | 1 | 2 = 1,
): PrattResult | null {
  const context = createParseContext<PrattResult['value']>({
    detail,
    parseType: parseTypeScriptType,
  });
  context.parseExpression = typeScriptExpressionPattern;
  return typeScriptExpressionPattern(nodes, index, 0, context);
};

export { typeScriptPratt };

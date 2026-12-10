import { CONFIDENCE } from '../confidence';
import type { SymbolKind } from '../kinds';
import type { GroupNode, Node, TokenNode } from '../nodes';
import { nodeRef } from '../refs';
import type { RefSink } from '../refs';
import { splitArgs } from '../split';

/**
 * C 表达式分析：只负责识别 refs，不计算表达式。
 *
 * - 调用：ident + 括号组 → call；直接单个 ident 参数 → argument；
 * - 复合参数 → 递归表达式，里面是 operand；
 * - 成员访问：. / -> 后面的 ident → access；成员调用再加 call；
 * - 其余 ident → operand；
 * - 括号组递归；强制转换 (T)x 里的 T 若在本地索引是类型，则作为 type。
 *
 * 不处理优先级、赋值读写拆分、宏展开。
 */

export interface CExpressionOptions {
  typeKind?: (name: string) => SymbolKind | undefined;
  symbolKind?: (name: string) => SymbolKind | undefined;
}

function isToken(node: Node | undefined, value: string): node is TokenNode {
  return Boolean(node && node.kind === 'token' && node.token.value === value);
}

function isIdentifier(node: Node | undefined): node is TokenNode {
  return Boolean(node && node.kind === 'token' && node.token.kind === 'identifier');
}

function isGroup(node: Node | undefined, open: string): node is GroupNode {
  return Boolean(node && node.kind === 'group' && node.open.value === open);
}

function emitCall(node: TokenNode, sink: RefSink, options: CExpressionOptions): void {
  sink.emit(
    nodeRef(node, {
      refType: 'call',
      kind: options.symbolKind?.(node.token.value) ?? 'unknown',
      confidence: CONFIDENCE.local,
    }),
  );
}

function emitArgument(node: TokenNode, sink: RefSink, options: CExpressionOptions): void {
  sink.emit(
    nodeRef(node, {
      refType: 'argument',
      kind: options.symbolKind?.(node.token.value) ?? 'unknown',
      confidence: CONFIDENCE.local,
    }),
  );
}

function emitAccess(node: TokenNode, sink: RefSink, options: CExpressionOptions): void {
  sink.emit(
    nodeRef(node, {
      refType: 'access',
      kind: options.symbolKind?.(node.token.value) ?? 'unknown',
      confidence: CONFIDENCE.local,
    }),
  );
}

function emitRead(node: TokenNode, sink: RefSink, options: CExpressionOptions): void {
  sink.emit(
    nodeRef(node, {
      refType: 'read',
      kind: options.symbolKind?.(node.token.value) ?? 'unknown',
      confidence: CONFIDENCE.structure,
    }),
  );
}

function emitOperand(node: TokenNode, sink: RefSink, options: CExpressionOptions): void {
  sink.emit(
    nodeRef(node, {
      refType: 'operand',
      kind: options.symbolKind?.(node.token.value) ?? 'unknown',
      confidence: CONFIDENCE.structure,
    }),
  );
}

const ASSIGNMENT_OPERATORS = new Set([
  '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '&&=', '||=', '??=',
]);

function isAssignmentOperator(node: Node | undefined): boolean {
  return Boolean(
    node &&
      node.kind === 'token' &&
      node.token.kind === 'operator' &&
      ASSIGNMENT_OPERATORS.has(node.token.value),
  );
}

function emitWrite(node: TokenNode, sink: RefSink, options: CExpressionOptions): void {
  sink.emit(
    nodeRef(node, {
      refType: 'write',
      kind: options.symbolKind?.(node.token.value) ?? 'unknown',
      confidence: CONFIDENCE.local,
    }),
  );
}

function emitType(node: TokenNode, kind: SymbolKind, sink: RefSink): void {
  sink.emit(nodeRef(node, { refType: 'type', kind, confidence: CONFIDENCE.structure }));
}

function analyzeArguments(group: GroupNode, sink: RefSink, options: CExpressionOptions): void {
  for (const argument of splitArgs(group)) {
    if (analyzeSimpleMemberChain(argument, sink, options)) {
      continue;
    }
    if (argument.length === 1 && isIdentifier(argument[0])) {
      emitArgument(argument[0], sink, options);
      continue;
    }
    analyzeCExpression(argument, sink, options);
  }
}

/**
 * 单个成员访问表达式作为参数：
 *   f(s.value)      → s: access, value: argument
 *   f(s.getValue()) → s: access, getValue: call
 */
function analyzeSimpleMemberChain(
  nodes: Node[],
  sink: RefSink,
  options: CExpressionOptions,
): boolean {
  if (nodes.length !== 3 && nodes.length !== 4) {
    return false;
  }
  const base = nodes[0];
  const operator = nodes[1];
  const member = nodes[2];
  if (!isIdentifier(base) || !isIdentifier(member)) {
    return false;
  }
  if (!isToken(operator, '.') && !isToken(operator, '->')) {
    return false;
  }

  emitAccess(base, sink, options);
  if (nodes.length === 3) {
    emitArgument(member, sink, options);
    return true;
  }

  const call = nodes[3];
  if (!isGroup(call, '(')) {
    return false;
  }
  emitCall(member, sink, options);
  analyzeArguments(call, sink, options);
  return true;
}

export function analyzeCExpression(
  nodes: Node[],
  sink: RefSink,
  options: CExpressionOptions = {},
): void {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!node) {
      continue;
    }

    if (node.kind === 'group') {
      if (node.open.value === '(') {
        // 强制转换 (T)x：组内只有一个类型名
        const inner = node.children.filter(
          (child) => !(child.kind === 'token' && (child.token.kind === 'keyword' || child.token.value === '*')),
        );
        if (inner.length === 1 && isIdentifier(inner[0])) {
          const kind = options.typeKind?.(inner[0].token.value);
          if (kind) {
            emitType(inner[0], kind, sink);
            continue;
          }
        }
      }
      analyzeCExpression(node.children, sink, options);
      continue;
    }

    if (node.kind !== 'token' || node.token.kind !== 'identifier') {
      continue;
    }

    const name = node.token.value;
    const prev = nodes[index - 1];
    const next = nodes[index + 1];
    const isMember = isToken(prev, '.') || isToken(prev, '->');
    const isReceiver = isToken(next, '.') || isToken(next, '->');
    const isCall = isGroup(next, '(');

    // 成员访问的“容器/接收者”：s.value 里的 s
    if (isReceiver) {
      emitAccess(node, sink, options);
      continue;
    }

    if (isMember) {
      if (isCall) {
        emitCall(node, sink, options);
        analyzeArguments(next, sink, options);
        index += 1;
      } else if (isAssignmentOperator(next)) {
        emitWrite(node, sink, options);
      } else {
        // 成员本身的普通读/运算
        emitRead(node, sink, options);
      }
      continue;
    }

    if (isAssignmentOperator(next)) {
      emitWrite(node, sink, options);
      continue;
    }

    if (isCall) {
      emitCall(node, sink, options);
      analyzeArguments(next, sink, options);
      index += 1;
      continue;
    }

    emitOperand(node, sink, options);
  }
}

import type { RefKind, SymbolKind } from './kinds';
import type { Node, TokenNode } from './nodes';
import type { AnalyzedLineRef } from './types';

/** 由节点（通常是标识符 token）生成一条引用记录 */
export function nodeRef(
  node: TokenNode,
  options: {
    kind?: SymbolKind;
    refType: RefKind;
    source?: 'syntax' | 'semantic';
    confidence?: number;
  },
): AnalyzedLineRef {
  return {
    name: node.token.value,
    kind: options.kind ?? 'unknown',
    refType: options.refType,
    start: node.start,
    end: node.end,
    source: options.source ?? 'syntax',
    confidence: options.confidence ?? 0.6,
  };
}

/** 发射器接口：规则通过它把结果送出去，不需要返回值穿层 */
export interface RefSink {
  emit(ref: AnalyzedLineRef): void;
  emitCall(node: TokenNode, confidence?: number): void;
  emitConstruct(node: TokenNode): void;
  emitDeclaration(node: TokenNode, kind: SymbolKind, confidence?: number): void;
  emitTypeRef(node: TokenNode, confidence?: number): void;
  emitRead(node: TokenNode, confidence?: number): void;
  emitWrite(node: TokenNode, confidence?: number): void;
  emitArgument(node: TokenNode, confidence?: number): void;
  emitOperand(node: TokenNode, confidence?: number): void;
}

/** 给语言/规则用的标准 sink 实现 */
export function createRefSink(refs: AnalyzedLineRef[]): RefSink {
  const push = (ref: AnalyzedLineRef): void => {
    refs.push(ref);
  };
  return {
    emit: push,
    emitCall: (node, confidence = 0.6) =>
      push(nodeRef(node, { refType: 'call', kind: 'unknown', confidence })),
    emitConstruct: (node) =>
      push(nodeRef(node, { refType: 'construct', kind: 'unknown', confidence: 0.9 })),
    emitDeclaration: (node, kind, confidence = 1) =>
      push(nodeRef(node, { refType: 'declaration', kind, confidence })),
    emitTypeRef: (node, confidence = 0.7) =>
      push(nodeRef(node, { refType: 'type', kind: 'unknown', confidence })),
    emitRead: (node, confidence = 0.5) =>
      push(nodeRef(node, { refType: 'read', kind: 'unknown', confidence })),
    emitWrite: (node, confidence = 0.6) =>
      push(nodeRef(node, { refType: 'write', kind: 'unknown', confidence })),
    emitArgument: (node, confidence = 0.6) =>
      push(nodeRef(node, { refType: 'argument', kind: 'unknown', confidence })),
    emitOperand: (node, confidence = 0.6) =>
      push(nodeRef(node, { refType: 'operand', kind: 'unknown', confidence })),
  };
}

/** 判断一个节点是不是标识符 token（规则里高频使用） */
export function isIdentifier(node: Node | undefined): node is TokenNode {
  return Boolean(node && node.kind === 'token' && node.token.kind === 'identifier');
}

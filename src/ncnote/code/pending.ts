import type { RefKind, SymbolKind } from './kinds';
import type { TokenNode } from './nodes';

/**
 * 待填符号表：词法层收集的符号，每解决一个就删一个。
 *
 * 用 Map 而不是 Set：除了 key，还要带 TokenNode、已拿到的 kind、
 * 已填的 refType、尝试过的规则等元数据。Map 本身就有 set/delete/size/values。
 */

export type PendingStage = 'kind' | 'refType' | 'done';

export interface PendingSymbol {
  /** 稳定 key（默认用 L1 的 node.id） */
  key: string;
  node: TokenNode;
  stage: PendingStage;
  kind?: SymbolKind;
  refType?: RefKind;
  confidence?: number;
  /** 已经试过哪些规则，调试/防重复用 */
  triedRules: string[];
}

export type PendingTable = Map<string, PendingSymbol>;

export function createPendingTable(): PendingTable {
  return new Map();
}

/** 加入一个待填符号；已存在时保留原对象，避免重置进度 */
export function addPending(
  table: PendingTable,
  node: TokenNode,
  key: string = node.id,
): PendingSymbol {
  const existing = table.get(key);
  if (existing) {
    return existing;
  }
  const symbol: PendingSymbol = {
    key,
    node,
    stage: 'kind',
    triedRules: [],
  };
  table.set(key, symbol);
  return symbol;
}

export function getPending(table: PendingTable, key: string): PendingSymbol | undefined {
  return table.get(key);
}

/** 填掉一个：删除并返回是否真的存在 */
export function fillPending(table: PendingTable, key: string): boolean {
  return table.delete(key);
}

/** 取走一个未填的（插入顺序第一个），同时从表中删除 */
export function takePending(table: PendingTable): PendingSymbol | undefined {
  const first = table.values().next();
  if (first.done) {
    return undefined;
  }
  table.delete(first.value.key);
  return first.value;
}

/** 只查看、不删除 */
export function peekPending(table: PendingTable): PendingSymbol | undefined {
  const first = table.values().next();
  return first.done ? undefined : first.value;
}

export function pendingEmpty(table: PendingTable): boolean {
  return table.size === 0;
}

export function pendingSize(table: PendingTable): number {
  return table.size;
}

export function pendingSymbols(table: PendingTable): PendingSymbol[] {
  return [...table.values()];
}

export function markPendingKind(
  table: PendingTable,
  key: string,
  kind: SymbolKind,
): PendingSymbol | undefined {
  const symbol = table.get(key);
  if (!symbol) {
    return undefined;
  }
  symbol.kind = kind;
  symbol.stage = 'refType';
  return symbol;
}

export function markPendingRefType(
  table: PendingTable,
  key: string,
  refType: RefKind,
  confidence?: number,
): PendingSymbol | undefined {
  const symbol = table.get(key);
  if (!symbol) {
    return undefined;
  }
  symbol.refType = refType;
  symbol.confidence = confidence;
  symbol.stage = 'done';
  return symbol;
}

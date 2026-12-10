import type { SymbolKind } from './kinds';

/**
 * 项目级符号表（.c / .cpp 共用）。
 *
 * 目前是“分析过哪些文件就登记哪些符号”的增量表：
 * - C 的 getCFileIndex 会整文件登记；
 * - C++ 逐行分析时登记当前行声明；
 * - 查询时优先当前文件，再跨文件。
 *
 * 不扫描整个工作区；需要完整索引时再补后台扫描。
 */

export interface ProjectSymbol {
  name: string;
  kind: SymbolKind;
  uri: string;
  line: number;
  start: number;
  end: number;
  language: 'c' | 'cpp';
}

const files = new Map<string, Map<string, ProjectSymbol>>();

function ensureFile(uri: string): Map<string, ProjectSymbol> {
  let map = files.get(uri);
  if (!map) {
    map = new Map();
    files.set(uri, map);
  }
  return map;
}

export function registerFileSymbols(uri: string, symbols: ProjectSymbol[]): void {
  const map = ensureFile(uri);
  map.clear();
  for (const symbol of symbols) {
    map.set(`${symbol.name}:${symbol.start}`, symbol);
  }
}

export function upsertProjectSymbol(symbol: ProjectSymbol): void {
  ensureFile(symbol.uri).set(`${symbol.name}:${symbol.start}`, symbol);
}

export function lookupProjectSymbols(name: string, preferUri?: string): ProjectSymbol[] {
  const out: ProjectSymbol[] = [];
  for (const [uri, map] of files) {
    for (const symbol of map.values()) {
      if (symbol.name === name) {
        out.push(symbol);
      }
    }
    void uri;
  }
  if (preferUri) {
    out.sort((a, b) => Number(b.uri === preferUri) - Number(a.uri === preferUri));
  }
  return out;
}

export function lookupProjectKind(name: string, preferUri?: string): SymbolKind | undefined {
  return lookupProjectSymbols(name, preferUri)[0]?.kind;
}

export function clearProjectIndex(): void {
  files.clear();
}

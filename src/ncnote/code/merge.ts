import { CONFIDENCE } from './confidence';
import type { AnalyzedLineRef, SemanticFact } from './types';

export type AnalysisRecord = AnalyzedLineRef | SemanticFact;

function factKey(name: string, start: number, end: number): string {
  return `${start}:${end}:${name}`;
}

export interface MergeSemanticOptions {
  /**
   * 是否允许语义 kind 覆盖已有的声明 kind。
   * 默认 false：C 的 macro/typedef/struct/enum/constant 由语法结构判定更准，
   * 语言服务没有对应的 LSP kind（如 macro、typedef），不能拿它覆盖。
   */
  overrideDeclarations?: boolean;
}

/**
 * 把语义事实合并进 L2/L3 的记录：
 * - 同一位置、同一名字的语义 kind 覆盖结构记录的 kind；
 * - 置信度取 1.0（用户的信任模型：语言服务如实回答）；
 * - source 标为 semantic（kind 来自语言服务）；
 * - refType 保留结构记录给出的值；
 * - 声明记录默认不让语义覆盖已知 kind（C 的 struct/enum/typedef/macro/constant）。
 */
export function mergeSemanticFacts(
  refs: AnalyzedLineRef[],
  facts: SemanticFact[],
  options: MergeSemanticOptions = {},
): AnalyzedLineRef[] {
  if (facts.length === 0) {
    return refs;
  }

  const byKey = new Map<string, SemanticFact>();
  for (const fact of facts) {
    const key = factKey(fact.name, fact.start, fact.end);
    const existing = byKey.get(key);
    if (!existing || fact.confidence > existing.confidence) {
      byKey.set(key, fact);
    }
  }

  return refs.map((ref) => {
    const fact = byKey.get(factKey(ref.name, ref.start, ref.end));
    if (!fact) {
      return ref;
    }

    const isDeclaration = ref.refType === 'declaration' || ref.refType === 'definition';
    if (isDeclaration && ref.kind !== 'unknown' && !options.overrideDeclarations) {
      return ref;
    }

    return {
      ...ref,
      kind: fact.kind,
      confidence: CONFIDENCE.semantic,
      source: 'semantic',
    };
  });
}

/**
 * 同一位置、同一 refType 的记录去重，保留置信度最高的那条。
 * （不同 refType 允许并存，例如 argument + operand。）
 */
export function mergeRefsByConfidence(refs: AnalyzedLineRef[]): AnalyzedLineRef[] {
  const best = new Map<string, AnalyzedLineRef>();
  for (const ref of refs) {
    const key = `${ref.start}:${ref.end}:${ref.refType}`;
    const existing = best.get(key);
    if (!existing) {
      best.set(key, ref);
      continue;
    }

    const preferNew =
      ref.confidence > existing.confidence ||
      (ref.confidence === existing.confidence &&
        ref.source === 'semantic' &&
        existing.source !== 'semantic');
    const winner = preferNew ? ref : existing;
    const loser = preferNew ? existing : ref;

    // 置信度高的记录赢了，但 kind 可能是 unknown（例如 L2 只说“这是声明”，
    // L3 才知道是 typeAlias）；用输家的已知 kind 补上，置信度仍取赢家。
    best.set(
      key,
      winner.kind === 'unknown' && loser.kind !== 'unknown'
        ? { ...winner, kind: loser.kind }
        : winner,
    );
  }
  return [...best.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

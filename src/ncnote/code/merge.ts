import { CONFIDENCE } from './confidence';
import type { AnalyzedLineRef, SemanticFact } from './types';

export type AnalysisRecord = AnalyzedLineRef | SemanticFact;

function factKey(name: string, start: number, end: number): string {
  return `${start}:${end}:${name}`;
}

/**
 * 把语义事实合并进 L2/L3 的记录：
 * - 同一位置、同一名字的语义 kind 覆盖结构记录的 kind；
 * - 置信度取 1.0（用户的信任模型：语言服务如实回答）；
 * - source 标为 semantic（kind 来自语言服务）；
 * - refType 保留结构记录给出的值。
 */
export function mergeSemanticFacts(
  refs: AnalyzedLineRef[],
  facts: SemanticFact[],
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
    const fact =
      byKey.get(factKey(ref.name, ref.start, ref.end)) ??
      byKey.get(factKey(ref.name, ref.start, ref.end));
    if (!fact) {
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
    if (ref.confidence > existing.confidence) {
      best.set(key, ref);
    } else if (ref.confidence === existing.confidence && ref.source === 'semantic' && existing.source !== 'semantic') {
      best.set(key, ref);
    }
  }
  return [...best.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * 规则辅助：先用"遮罩/占位符"处理已知片段，再做正则匹配。
 *
 * 典型用法：把嵌套表达式替换成 <S>，然后只对"外层形状"跑正则，
 * 这样不必为嵌套语法写自动机。
 */

export interface Span {
  start: number;
  end: number;
}

export interface MaskedSpan {
  /** 占位符在 masked 文本中的位置 */
  placeholderStart: number;
  placeholderEnd: number;
  /** 原文本中的区间 */
  original: Span;
}

export interface MaskResult {
  text: string;
  spans: MaskedSpan[];
}

/**
 * 把若干区间替换成占位符（默认 `<S>`）。
 * 区间按起点排序、重叠的合并处理；返回 masked 文本和占位符映射。
 */
export function maskSpans(
  text: string,
  spans: readonly Span[],
  placeholder = '<S>',
): MaskResult {
  const sorted = [...spans]
    .filter((span) => span.start >= 0 && span.end > span.start && span.start < text.length)
    .sort((a, b) => a.start - b.start);

  // 先把重叠/相邻区间合并，避免留下零碎字符
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, Math.min(span.end, text.length));
      continue;
    }
    merged.push({ start: span.start, end: Math.min(span.end, text.length) });
  }

  let cursor = 0;
  let masked = '';
  const mapped: MaskedSpan[] = [];

  for (const span of merged) {
    masked += text.slice(cursor, span.start);
    const placeholderStart = masked.length;
    masked += placeholder;
    mapped.push({
      placeholderStart,
      placeholderEnd: placeholderStart + placeholder.length,
      original: { start: span.start, end: Math.min(span.end, text.length) },
    });
    cursor = Math.min(span.end, text.length);
  }

  masked += text.slice(cursor);
  return { text: masked, spans: mapped };
}

/**
 * 先遮罩再跑正则。返回 match 和 masked 文本。
 * 正则里的占位符请用 `placeholder` 参数对应的字符串（默认 <S>）。
 */
export function matchMasked(
  text: string,
  pattern: RegExp,
  spans: readonly Span[],
  placeholder = '<S>',
): { match: RegExpExecArray | null; masked: string } {
  const result = maskSpans(text, spans, placeholder);
  return { match: pattern.exec(result.text), masked: result.text };
}

/**
 * 从正则的捕获组反查被遮罩的原区间。
 * index 是捕获组在 masked 文本中的起点；找不到返回 null。
 */
export function originalSpanFor(masked: MaskResult, index: number): Span | null {
  for (const span of masked.spans) {
    if (index >= span.placeholderStart && index < span.placeholderEnd) {
      return span.original;
    }
  }
  return null;
}

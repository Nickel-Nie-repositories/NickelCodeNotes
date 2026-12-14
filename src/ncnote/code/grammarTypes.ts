import type { Node } from './nodes';
import type { TokenKind } from './types';

export type GrammarDetail = 0 | 1 | 2;

export interface GrammarCaptureBase {
  capture?: string;
}

export interface GrammarTokenPattern extends GrammarCaptureBase {
  kind: 'token';
  tokenKind?: TokenKind | TokenKind[];
  value?: string | string[];
}

export interface GrammarGroupPattern extends GrammarCaptureBase {
  kind: 'group';
  open?: string | string[];
  /** 组内完整文法；不写就只把组当单个原子 */
  children?: GrammarPattern;
}

export interface GrammarReducedPattern extends GrammarCaptureBase {
  kind: 'reduced';
  label?: string | string[];
}

export interface GrammarChoicePattern extends GrammarCaptureBase {
  kind: 'choice';
  alternatives: GrammarPattern[];
}

export interface GrammarReferencePattern extends GrammarCaptureBase {
  kind: 'reference';
  rule: string;
}

export interface GrammarSequencePattern extends GrammarCaptureBase {
  kind: 'sequence';
  parts: GrammarPattern[];
}

export interface GrammarRepeatPattern extends GrammarCaptureBase {
  kind: 'repeat';
  pattern: GrammarPattern;
  min?: number;
  max?: number;
}

export interface GrammarExpressionPattern extends GrammarCaptureBase {
  kind: 'expression';
  /** full：调 Pratt；opaque：不展开内部 */
  mode?: 'full' | 'opaque';
  /** detail 低于该值时也走 opaque；默认 0（detail=0 不展开） */
  minDetail?: GrammarDetail;
  /** opaque 扫描时的顶层结束 token */
  stop?: string[];
}

export type GrammarPattern =
  | GrammarTokenPattern
  | GrammarGroupPattern
  | GrammarReducedPattern
  | GrammarChoicePattern
  | GrammarReferencePattern
  | GrammarSequencePattern
  | GrammarRepeatPattern
  | GrammarExpressionPattern;

export interface GrammarAstNode {
  id: string;
  kind: string;
  rule?: string;
  start: number;
  end: number;
  tokenKind?: TokenKind;
  value?: string;
  opaque?: boolean;
  children: GrammarAstNode[];
  bindings?: Record<string, GrammarAstNode | GrammarAstNode[]>;
}

export interface GrammarParseResult<T> {
  value: T;
  next: number;
}

export interface GrammarExpressionParser {
  (
    nodes: Node[],
    index: number,
    context: GrammarContext,
  ): GrammarParseResult<GrammarAstNode> | null;
}

export interface GrammarParseOptions {
  detail?: GrammarDetail;
  parseExpression?: GrammarExpressionParser;
  trace?: (message: string) => void;
}

export interface GrammarContext {
  detail: GrammarDetail;
  parseExpression?: GrammarExpressionParser;
  trace?: (message: string) => void;
  /** 防止左递归死循环：key 是 rule@index */
  active: Set<string>;
  nextId: () => string;
}

export interface GrammarDefinition {
  rules: Record<string, GrammarPattern>;
}

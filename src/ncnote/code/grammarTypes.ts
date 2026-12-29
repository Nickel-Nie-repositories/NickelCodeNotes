import type { TokenKind } from './types';
import type { AstNode, ParseResult } from './syntax/ast';
import type {
  GrammarDetail,
  ParseContext,
  ParseExpressionEntry,
  ParseTypeEntry,
} from './parseContext';

export type { GrammarDetail } from './parseContext';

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

/**
 * 过渡期类型：当前 GrammarPattern 仍输出旧 AstNode。
 * 新语法层目标输出是 `ir/source.ts` 的 SourceIR，等 BNF/动作接入后切换。
 */
export type GrammarAstNode = AstNode;

export type GrammarParseResult<T> = ParseResult<T>;

export type GrammarExpressionParser =
  ParseExpressionEntry<GrammarAstNode>;

export interface GrammarParseOptions {
  detail?: GrammarDetail;
  parseExpression?: GrammarExpressionParser;
  parseType?: ParseTypeEntry<GrammarAstNode>;
  trace?: (message: string) => void;
}

/** 过渡期保留的类型别名；与 Pratt 共用同一个 ParseContext。 */
export type GrammarContext = ParseContext<GrammarAstNode>;

export interface GrammarDefinition {
  rules: Record<string, GrammarPattern>;
}

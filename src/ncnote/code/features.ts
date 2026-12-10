import type { RefKind, SymbolKind } from './kinds';

/**
 * 语言功能表：语言层向外部暴露“某类符号可以执行哪些操作”。
 *
 * 这一层只描述功能，不实现功能；webview 右键菜单、命令分发都用这里的表。
 */

export interface LanguageFeature {
  /** 稳定 ID，建议用语言/符号类别前缀，如 c.function.references */
  id: string;
  /** 功能短名，用于分组/调试 */
  label: string;
  /** 菜单标签模板，支持 ${kind} 和 ${name} */
  menuLabel: string;
  /** 适用于哪些符号 kind */
  appliesTo: SymbolKind[];
}

export interface FeatureSymbol {
  name: string;
  kind: SymbolKind;
  refType?: RefKind;
  start?: number;
  end?: number;
}

export interface FeatureAction {
  featureId: string;
  label: string;
  /** 功能分组名，如「展开引用」；webview 按它而不是按符号分组 */
  featureLabel?: string;
  /** 语句级功能（appliesTo 为空）没有符号 */
  symbol?: FeatureSymbol;
  /** 菜单里这个符号的显示名，如「函数 f」 */
  symbolLabel?: string;
  languageId?: string;
}

/** 所有功能统一返回“代码位置列表” */
export interface CodeLocation {
  path: string;
  /** 1-based */
  line: number;
  /** 1-based */
  column: number;
  endLine?: number;
  endColumn?: number;
  language?: string;
  symbol?: string;
}

export interface FeatureHandlerContext {
  languageId: string;
  featureId: string;
  symbol?: FeatureSymbol;
  /** 语句级功能的当前位置（1-based） */
  location?: CodeLocation;
  /** 当前文档全文，供语言实现做轻量扫描 */
  text?: string;
  /** 可选的来源文档，供语言实现使用 */
  documentUri?: string;
}

export type FeatureHandler = (
  context: FeatureHandlerContext,
) => Promise<CodeLocation[]>;

const KIND_LABELS: Record<string, string> = {
  function: '函数',
  method: '方法',
  constructor: '构造函数',
  destructor: '析构函数',
  variable: '变量',
  constant: '常量',
  field: '字段',
  property: '属性',
  parameter: '参数',
  class: '类',
  struct: '结构体',
  union: '联合体',
  interface: '接口',
  trait: 'trait',
  enum: '枚举',
  enumMember: '枚举成员',
  typeAlias: '类型别名',
  typeParameter: '类型参数',
  macro: '宏',
  namespace: '命名空间',
  module: '模块',
  package: '包',
  file: '文件',
  event: '事件',
  operator: '运算符',
  decorator: '装饰器',
  unknown: '符号',
};

export function symbolKindLabel(kind: SymbolKind): string {
  return KIND_LABELS[kind] ?? kind;
}

/** 语义 kind 缺失时，用引用类型做兜底，保证调用/参数也能出菜单 */
const REF_TYPE_FALLBACK: Partial<Record<RefKind, SymbolKind>> = {
  call: 'function',
  construct: 'class',
  argument: 'variable',
  operand: 'variable',
  read: 'variable',
  write: 'variable',
  type: 'typeAlias',
  access: 'field',
};

export function effectiveSymbolKind(symbol: FeatureSymbol): SymbolKind {
  if (symbol.kind && symbol.kind !== 'unknown') {
    return symbol.kind;
  }
  return (symbol.refType && REF_TYPE_FALLBACK[symbol.refType]) || 'unknown';
}

export function featuresForSymbolKind(
  features: LanguageFeature[],
  kind: SymbolKind,
): LanguageFeature[] {
  return features.filter(
    (feature) => feature.appliesTo.length > 0 && feature.appliesTo.includes(kind),
  );
}

/** 语句级功能：appliesTo 为空，不挂在任何符号上 */
export function statementFeatures(features: LanguageFeature[]): LanguageFeature[] {
  return features.filter((feature) => feature.appliesTo.length === 0);
}

export function formatFeatureLabel(
  feature: LanguageFeature,
  symbol?: FeatureSymbol,
): string {
  if (!symbol) {
    return feature.menuLabel;
  }
  const kind = effectiveSymbolKind(symbol);
  return feature.menuLabel
    .replace(/\$\{kind\}/g, symbolKindLabel(kind))
    .replace(/\$\{name\}/g, symbol.name);
}

/** 生成某个语言、某个已分析符号列表的全部右键动作 */
export function buildFeatureActions(
  features: LanguageFeature[],
  symbols: FeatureSymbol[],
): FeatureAction[] {
  const actions: FeatureAction[] = [];
  for (const symbol of symbols) {
    const kind = effectiveSymbolKind(symbol);
    const seen = new Set<string>();
    for (const feature of featuresForSymbolKind(features, kind)) {
      if (seen.has(feature.id)) {
        continue;
      }
      seen.add(feature.id);
      actions.push({
        featureId: feature.id,
        label: formatFeatureLabel(feature, symbol),
        featureLabel: feature.label,
        symbol,
        symbolLabel: `${symbolKindLabel(kind)} ${symbol.name}`,
      });
    }
  }
  return actions;
}

/** 语句级动作：不依赖符号，调用时只带当前位置 */
export function buildStatementFeatureActions(
  features: LanguageFeature[],
): FeatureAction[] {
  return statementFeatures(features).map((feature) => ({
    featureId: feature.id,
    label: formatFeatureLabel(feature),
    featureLabel: feature.label,
  }));
}

/** 按符号分组，方便 webview 构造子菜单；语句级动作不分组 */
export function groupFeatureActions(
  actions: FeatureAction[],
): Map<string, FeatureAction[]> {
  const grouped = new Map<string, FeatureAction[]>();
  for (const action of actions) {
    if (!action.symbol) {
      continue;
    }
    const key = `${action.symbol.name}:${action.symbol.start ?? -1}:${action.symbol.end ?? -1}`;
    const list = grouped.get(key);
    if (list) {
      list.push(action);
    } else {
      grouped.set(key, [action]);
    }
  }
  return grouped;
}

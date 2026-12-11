import type { LanguageFeature, FeatureSymbol } from './code/features';
import type { RefKind, SymbolKind } from './code/kinds';

/**
 * provider 侧的菜单声明：菜单显示什么、需要语言层哪个功能、是否反复展开。
 * 语言层不参与这份表，也不认识这些 label。
 */
export interface MenuFeature {
  id: string;
  /** 菜单里的功能分组名 */
  label: string;
  /** 需要的语言功能 id */
  languageFeature: string;
  /** symbol：挂在符号上；statement：语句级，不带符号 */
  scope: 'symbol' | 'statement';
  /** true 时 provider 对返回的新位置继续调用同一个语言功能 */
  repeat?: boolean;
}

export const MENU_FEATURES: MenuFeature[] = [
  {
    id: 'menu.references',
    label: '展开引用',
    languageFeature: 'references',
    scope: 'symbol',
  },
  {
    id: 'menu.internalReferences',
    label: '展开内部引用',
    languageFeature: 'internalReferences',
    scope: 'symbol',
  },
  {
    id: 'menu.tracePrevious',
    label: '追溯变量',
    languageFeature: 'tracePrevious',
    scope: 'symbol',
  },
  {
    id: 'menu.traceNext',
    label: '跟踪变量',
    languageFeature: 'traceNext',
    scope: 'symbol',
  },
  {
    id: 'menu.expandNext',
    label: '展开下一步骤',
    languageFeature: 'expandNext',
    scope: 'statement',
  },
];

export interface FeatureAction {
  menuId: string;
  /** 功能分组名，如「展开引用」 */
  featureLabel: string;
  /** 要调用的语言功能 */
  languageFeature: string;
  /** 语句级按钮的文案；符号级动作不用 */
  label: string;
  /** 语句级功能没有符号 */
  symbol?: FeatureSymbol;
  /** 符号子项显示名，如「函数 f」 */
  symbolLabel?: string;
  languageId?: string;
  repeat?: boolean;
}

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

function featureById(
  features: LanguageFeature[],
  id: string,
): LanguageFeature | undefined {
  return features.find((feature) => feature.id === id);
}

/**
 * 语言能提供某功能且该功能适用于符号 kind 时，才生成动作。
 * 菜单声明只关心语言功能 id，不关心语言实现。
 */
export function buildMenuActions(
  languageFeatures: LanguageFeature[],
  symbols: FeatureSymbol[],
): FeatureAction[] {
  const actions: FeatureAction[] = [];

  for (const symbol of symbols) {
    const kind = effectiveSymbolKind(symbol);
    for (const menu of MENU_FEATURES) {
      if (menu.scope !== 'symbol') {
        continue;
      }
      const feature = featureById(languageFeatures, menu.languageFeature);
      if (!feature || !feature.appliesTo.includes(kind)) {
        continue;
      }
      actions.push({
        menuId: menu.id,
        featureLabel: menu.label,
        languageFeature: menu.languageFeature,
        label: menu.label,
        symbol,
        symbolLabel: `${symbolKindLabel(kind)} ${symbol.name}`,
        ...(menu.repeat ? { repeat: true } : {}),
      });
    }
  }

  for (const menu of MENU_FEATURES) {
    if (menu.scope !== 'statement') {
      continue;
    }
    if (!featureById(languageFeatures, menu.languageFeature)) {
      continue;
    }
    actions.push({
      menuId: menu.id,
      featureLabel: menu.label,
      languageFeature: menu.languageFeature,
      label: menu.label,
      ...(menu.repeat ? { repeat: true } : {}),
    });
  }

  return actions;
}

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

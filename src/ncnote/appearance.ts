import * as vscode from 'vscode';

/** 外观设置项在扩展内部的键名 */
export type AppearanceKey =
  | 'pinStyle'
  | 'pinPosition'
  | 'noteTextOffset'
  | 'noteShadow'
  | 'noteRotate'
  | 'noteFold'
  | 'notePress';

/** 每个键当前选中的值 */
export type Appearance = Record<AppearanceKey, string | number>;

export interface AppearanceOption {
  value: string;
  label: string;
  hint: string;
}

interface ControlBase {
  key: AppearanceKey;
  /** settings.json 里的配置键，相对于 nickelCodeNotes. */
  config: string;
  title: string;
  description: string;
}

/** 枚举型：渲染成下拉框，值变成 CSS class */
export interface SelectControl extends ControlBase {
  kind: 'select';
  /** CSS class 前缀：画板用 note--<prefix>-<value>，面板示例用 preview-note--<prefix>-<value> */
  prefix: string;
  options: AppearanceOption[];
  default: string;
}

/** 数值型：渲染成滑块，值变成 CSS 变量 */
export interface RangeControl extends ControlBase {
  kind: 'range';
  cssVar: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  default: number;
}

export type AppearanceControl = SelectControl | RangeControl;

const SECTION = 'nickelCodeNotes';

/**
 * 唯一的事实来源：设置项、控件、默认值、CSS 名全部由这张表派生。
 */
export const APPEARANCE_CONTROLS: AppearanceControl[] = [
  {
    kind: 'select',
    key: 'pinStyle',
    prefix: 'pin',
    config: 'pin.style',
    title: '图钉风格',
    description: '便签顶部的做法。',
    default: 'pin',
    options: [
      { value: 'none', label: '无', hint: '不凸出任何东西，只在上沿压一条暗痕' },
      { value: 'tape', label: '胶带', hint: '半透明胶条压在纸的上沿' },
      { value: 'pin', label: '图钉', hint: '红色圆头钉' },
      { value: 'ring', label: '活页环', hint: '金属圆环，环孔透过纸面看到背景' },
    ],
  },
  {
    kind: 'select',
    key: 'pinPosition',
    prefix: 'pos',
    config: 'pin.position',
    title: '图钉位置',
    description: '装饰贴在便签上沿的哪个位置。',
    default: 'center',
    options: [
      { value: 'left', label: '左上', hint: '' },
      { value: 'right', label: '右上', hint: '' },
      { value: 'center', label: '居中', hint: '' },
    ],
  },
  {
    kind: 'range',
    key: 'noteTextOffset',
    cssVar: '--text-offset',
    config: 'note.textOffset',
    title: '文字下移',
    description: '便签顶部留出的空白，文字整体往下挪。',
    min: 0,
    max: 40,
    step: 2,
    unit: 'px',
    default: 14,
  },
  {
    kind: 'select',
    key: 'noteShadow',
    prefix: 'shadow',
    config: 'note.shadow',
    title: '阴影',
    description: '纸张离平面的距离感。',
    default: 'double',
    options: [
      { value: 'off', label: '无阴影', hint: '完全平贴' },
      { value: 'single', label: '单层', hint: '一层柔和投影' },
      { value: 'double', label: '双层', hint: '近处小阴影 + 远处大阴影' },
    ],
  },
  {
    kind: 'select',
    key: 'noteRotate',
    prefix: 'rotate',
    config: 'note.rotation',
    title: '倾斜',
    description: '便签轻微歪一点，更像手贴上去的。',
    default: 'slight',
    options: [
      { value: 'none', label: '端正', hint: '不旋转' },
      { value: 'slight', label: '轻微', hint: '约 -0.7°' },
      { value: 'strong', label: '明显', hint: '约 -2°' },
    ],
  },
  {
    kind: 'select',
    key: 'noteFold',
    prefix: 'fold',
    config: 'note.fold',
    title: '卷边',
    description: '便签一角微微翘起。',
    default: 'none',
    options: [
      { value: 'none', label: '无卷边', hint: '' },
      { value: 'right', label: '右下卷起', hint: '' },
      { value: 'left', label: '左下卷起', hint: '' },
    ],
  },
  {
    kind: 'select',
    key: 'notePress',
    prefix: 'press',
    config: 'note.press',
    title: '底部压痕',
    description: '纸面底部压暗，模拟被按住的地方。',
    default: 'on',
    options: [
      { value: 'off', label: '关闭', hint: '' },
      { value: 'on', label: '开启', hint: '' },
    ],
  },
];

export const DEFAULT_APPEARANCE: Appearance = buildDefaults();

export function isAppearanceKey(value: unknown): value is AppearanceKey {
  return typeof value === 'string' && APPEARANCE_CONTROLS.some((control) => control.key === value);
}

/** 读取当前外观；未设置或值非法时回退到该项的默认值 */
export function readAppearance(): Appearance {
  const config = vscode.workspace.getConfiguration(SECTION);
  const result = {} as Appearance;

  for (const control of APPEARANCE_CONTROLS) {
    const raw = config.get<string | number>(control.config);

    if (control.kind === 'select') {
      result[control.key] =
        typeof raw === 'string' && control.options.some((option) => option.value === raw)
          ? raw
          : control.default;
    } else {
      result[control.key] =
        typeof raw === 'number' && Number.isFinite(raw)
          ? Math.min(Math.max(raw, control.min), control.max)
          : control.default;
    }
  }

  return result;
}

/** 画板便签需要的全部装饰 class（只来自枚举型设置） */
export function noteClasses(appearance: Appearance): string[] {
  return APPEARANCE_CONTROLS.filter((control): control is SelectControl => control.kind === 'select').map(
    (control) => `note--${control.prefix}-${appearance[control.key]}`,
  );
}

/** 画板便签需要的 CSS 变量（来自数值型设置） */
export function noteVars(appearance: Appearance): Record<string, string> {
  const vars: Record<string, string> = {};

  for (const control of APPEARANCE_CONTROLS) {
    if (control.kind === 'range') {
      vars[control.cssVar] = `${appearance[control.key]}${control.unit}`;
    }
  }

  return vars;
}

/**
 * 写入外观设置。`value` 传 undefined 表示「恢复默认」（删除用户设置）。
 * 统一写到 Global，避免污染工作区配置。
 */
export async function writeAppearance(
  key: AppearanceKey,
  value: string | number | undefined,
): Promise<void> {
  const control = APPEARANCE_CONTROLS.find((candidate) => candidate.key === key);
  if (!control) {
    return;
  }

  if (value !== undefined) {
    if (control.kind === 'select' && typeof value !== 'string') {
      return;
    }
    if (control.kind === 'range' && typeof value !== 'number') {
      return;
    }
  }

  await vscode.workspace
    .getConfiguration(SECTION)
    .update(control.config, value, vscode.ConfigurationTarget.Global);
}

function buildDefaults(): Appearance {
  const result = {} as Appearance;
  for (const control of APPEARANCE_CONTROLS) {
    result[control.key] = control.default;
  }
  return result;
}

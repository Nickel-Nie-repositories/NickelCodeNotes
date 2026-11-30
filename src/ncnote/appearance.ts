import * as vscode from 'vscode';

/** 外观设置项在扩展内部的键名 */
export type AppearanceKey =
  | 'pinStyle'
  | 'pinPosition'
  | 'noteShadow'
  | 'noteRotate'
  | 'noteFold'
  | 'notePress';

/** 每个键当前选中的值 */
export type Appearance = Record<AppearanceKey, string>;

export interface AppearanceOption {
  value: string;
  label: string;
  hint: string;
}

export interface AppearanceGroup {
  key: AppearanceKey;
  /** CSS class 前缀：画板用 note--<prefix>-<value>，面板示例用 preview-note--<prefix>-<value> */
  prefix: string;
  /** settings.json 里的配置键，相对于 nickelCodeNotes. */
  config: string;
  title: string;
  description: string;
  options: AppearanceOption[];
  /** 默认值，必须出现在 options 里 */
  default: string;
}

const SECTION = 'nickelCodeNotes';

/**
 * 唯一的事实来源：设置项、下拉框、默认值、CSS class 名全部由这张表派生。
 * 加一项外观只需要在这里加一条，再补对应的 CSS。
 */
export const APPEARANCE_GROUPS: AppearanceGroup[] = [
  {
    key: 'pinStyle',
    prefix: 'pin',
    config: 'pin.style',
    title: '图钉风格',
    description: '便签顶部的装饰。',
    default: 'pin',
    options: [
      { value: 'none', label: '无图钉', hint: '一张干净的纸' },
      { value: 'pin', label: '图钉', hint: '红色圆头钉' },
      { value: 'ring', label: '活页环', hint: '金属圆环' },
    ],
  },
  {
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
  return typeof value === 'string' && APPEARANCE_GROUPS.some((group) => group.key === value);
}

/** 读取当前外观；未设置或值非法时回退到该组的默认值 */
export function readAppearance(): Appearance {
  const config = vscode.workspace.getConfiguration(SECTION);
  const result = {} as Appearance;

  for (const group of APPEARANCE_GROUPS) {
    const raw = config.get<string>(group.config);
    result[group.key] = group.options.some((option) => option.value === raw)
      ? (raw as string)
      : group.default;
  }

  return result;
}

/**
 * 画板便签需要的全部装饰 class。
 * 由扩展侧算好再发给页面，页面不需要知道 key 和 prefix 的对应关系。
 */
export function noteClasses(appearance: Appearance): string[] {
  return APPEARANCE_GROUPS.map((group) => `note--${group.prefix}-${appearance[group.key]}`);
}

/**
 * 写入外观设置。`value` 传 undefined 表示「恢复默认」（删除用户设置）。
 * 统一写到 Global，避免污染工作区配置。
 */
export async function writeAppearance(key: AppearanceKey, value: string | undefined): Promise<void> {
  const group = APPEARANCE_GROUPS.find((candidate) => candidate.key === key);
  if (!group) {
    return;
  }

  await vscode.workspace
    .getConfiguration(SECTION)
    .update(group.config, value, vscode.ConfigurationTarget.Global);
}

function buildDefaults(): Appearance {
  const result = {} as Appearance;
  for (const group of APPEARANCE_GROUPS) {
    result[group.key] = group.default;
  }
  return result;
}

import * as vscode from 'vscode';

/** 外观设置项在扩展内部的键名 */
export type AppearanceKey =
  | 'noteTextOffset'
  | 'noteShadow'
  | 'noteRotate'
  | 'notePress'
  | 'noteFont'
  | 'noteTableMaxW'
  | 'noteTableMaxH'
  | 'notePhotoMaxW'
  | 'notePos'
  | 'notePaper'
  | 'notePin'
  | 'tablePos'
  | 'tableShadow'
  | 'tablePress'
  | 'tableFont'
  | 'tablePaper'
  | 'tablePin'
  | 'photoPos'
  | 'photoShadow'
  | 'photoRotate'
  | 'photoPress'
  | 'photoFont'
  | 'todoPaper'
  | 'todoPin'
  | 'todoPos'
  | 'todoShadow'
  | 'todoRotate'
  | 'todoPress'
  | 'todoFont'
  | 'annotationPaper'
  | 'annotationPin'
  | 'annotationPos'
  | 'annotationShadow'
  | 'annotationRotate'
  | 'annotationPress'
  | 'annotationFont'
  | 'shaderPaper'
  | 'shaderPin'
  | 'shaderPos'
  | 'shaderShadow'
  | 'shaderRotate'
  | 'shaderPress'
  | 'shaderFont'
  | 'motionLevel'
  | 'photoPaper'
  | 'photoPin'
  | 'bgColor'
  | 'bgTexture'
  | 'bgTextureSize'
  | 'bgGrid'
  | 'bgGridSize'
  | 'bgGridWidth'
  | 'bgGridDepth'
  | 'titleWidth'
  | 'titleAlign'
  | 'titleSize'
  | 'titleBorder'
  | 'titleColor'
  | 'titleMaterial'
  | 'titleOpacity'
  | 'inkColor1'
  | 'inkColor2'
  | 'inkColor3'
  | 'inkColor4'
  | 'inkColor5'
  | 'inkColor6'
  | 'barePinStyle'
  | 'ropeStyle'
  | 'ropeColor'
  | 'ropeAccent'
  | 'ropeWidth'
  | 'ropePhysics'
  | 'ropeCurve'
  | 'ropeSag'
  | 'ropeRough'
  | 'ropeShadow'
  | 'ribbonCurve'
  | 'ribbonSag'
  | 'ribbonGloss'
  | 'ribbonTwist'
  | 'ribbonShadow'
  | 'chainCurve'
  | 'chainSag'
  | 'chainShadow'
  | 'cableCurve'
  | 'cableSag'
  | 'cableGloss'
  | 'cableShadow'
  | 'twistedCurve'
  | 'twistedSag'
  | 'twistedPitch'
  | 'twistedShadow'
  | 'tapeCurve'
  | 'tapeSag'
  | 'tapeGloss'
  | 'tapeShadow'
  | 'lineCurve'
  | 'lineSag'
  | 'lineDash'
  | 'duoCurve'
  | 'duoSag'
  | 'duoPeriod'
  | 'duoSlant'
  | 'arrowStyle'
  | 'arrowColor'
  | 'arrowAccent'
  | 'arrowWidth'
  | 'arrowHead'
  | 'arrowTail'
  | 'ghostArrowColor'
  | 'ghostArrowWidth'
  | 'noteSelectionStyle'
  | 'noteSelectionColor'
  | 'ropeSelectionStyle'
  | 'ropeSelectionColor'
  | 'pinSelectionStyle'
  | 'pinSelectionColor'
  | 'noteSelectionWidth'
  | 'noteSelectionOffset'
  | 'ropeSelectionWidth'
  | 'ropeSelectionOffset'
  | 'pinSelectionWidth'
  | 'pinSelectionOffset'
  | 'tagLength'
  | 'tagThickness'
  | 'tagGap'
  | 'tagAlignLeft'
  | 'tagAlignRight'
  | 'tagAlignBottom'
  | 'tagShape'
  | 'titleCollapsed';

/** 每个键当前选中的值 */
export type Appearance = Record<AppearanceKey, string | number>;

export interface AppearanceOption {
  value: string;
  label: string;
  hint: string;
}

interface ControlBase {
  key: AppearanceKey;
  /** 面板里的小节标题，连续的同一节会被归到一组 */
  section: string;
  /** settings.json 里的配置键，相对于 nickelCodeNotes. */
  config: string;
  title: string;
  description: string;
  /** 只在设置页出现，不进外观面板（也不做示意图） */
  hidden?: boolean;
}

/** 枚举型：渲染成下拉框，值变成 CSS class */
export interface SelectControl extends ControlBase {
  kind: 'select';
  /** CSS class 前缀：画板用 note--<prefix>-<value>，面板示例用 preview-note--<prefix>-<value> */
  prefix: string;
  options: AppearanceOption[];
  default: string;
  /** 有这项就把选中的值映射成 CSS 变量 */
  cssVar?: string;
  /** 下拉值 → CSS 变量值 */
  cssValues?: Record<string, string>;
}

/** 数值型：渲染成滑块；有 cssVar 时同时写进 CSS 变量 */
export interface RangeControl extends ControlBase {
  kind: 'range';
  /** 有这项就同时写进 CSS 变量；背景尺寸这类由生成逻辑消费，没有变量 */
  cssVar?: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  default: number;
}

/** 颜色型：渲染成取色器 */
export interface ColorControl extends ControlBase {
  kind: 'color';
  default: string;
}

export type AppearanceControl = SelectControl | RangeControl | ColorControl;

const SECTION = 'nickelCodeNotes';

/** 网格线样式与 Office 边框线型同名 */
const DASH_PATTERN: Record<string, string> = {
  solid: '',
  dashed: '4 4',
  dotted: '1 6',
  dashDot: '6 3 1 3',
  dashDotDot: '6 3 1 3 1 3',
};

/** 网格单元边长（世界单位） */
export const GRID_CELL = 24;

/** 图钉/装饰的做法：三种便签各自选一份 */
const PIN_OPTIONS: AppearanceOption[] = [
  { value: 'none', label: '无', hint: '不凸出任何东西，只在上沿压一条暗痕' },
  { value: 'tape', label: '胶带', hint: '半透明胶条压在纸的上沿' },
  { value: 'magnet', label: '白板磁铁', hint: '扁平的圆片，几乎贴在纸面上' },
  { value: 'pin', label: '圆头图钉', hint: '有体积的球头，斜着钉进纸里，带落影' },
  { value: 'thumbtack', label: '平头图钉', hint: '平顶盖 + 柱身 + 帽沿，整体斜钉' },
  { value: 'ring', label: '活页环', hint: '金属圆环，环孔透过纸面看到背景' },
];

/** 绳子端头可选的形状（与 format.ts 的 ROPE_ENDS 对应） */
const ROPE_END_OPTIONS: AppearanceOption[] = [
  { value: 'none', label: '无', hint: '不加箭头' },
  { value: 'chevron', label: '普通箭头', hint: '两段折线' },
  { value: 'chevronIn', label: '倒普通箭头', hint: '两段折线，顶点朝内' },
  { value: 'triangle', label: '空心三角', hint: '只描边的三角' },
  { value: 'triangleFill', label: '实心三角', hint: '填主色的三角' },
  { value: 'diamond', label: '空心菱形', hint: '只描边的菱形' },
  { value: 'diamondFill', label: '实心菱形', hint: '填主色的菱形' },
];

/** 纸的类型：所有便签都可以从这几种里挑 */
const PAPER_OPTIONS: AppearanceOption[] = [  { value: 'note', label: '便签', hint: '现在的样子，一张方形便条' },
  { value: 'photo', label: '相纸', hint: '直角留白边框，标题在左上、说明在右下' },
  { value: 'plastic', label: '塑料卡', hint: '半透明塑料片，带高光和圆角' },
  { value: 'binder', label: '活页纸', hint: '左边一列打穿的孔 + 撕缝，内容有横线' },
  { value: 'tear', label: '记事本页', hint: '左边略有不齐的撕边 + 横线，没有孔' },
];

/** 每种便签都要单独配的公共外观（枚举三组共用） */
const KIND_DECORATIONS: Array<{
  suffix: string;
  prefix: string;
  config: string;
  title: string;
  description: string;
  default: string;
  options: AppearanceOption[];
}> = [
  {
    suffix: 'Pos',
    prefix: 'pos',
    config: 'pos',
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
    suffix: 'Shadow',
    prefix: 'shadow',
    config: 'shadow',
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
    suffix: 'Rotate',
    prefix: 'rotate',
    config: 'rotation',
    title: '倾斜',
    description: '整张纸的歪斜角度。',
    default: 'slight',
    options: [
      { value: 'none', label: '端正', hint: '' },
      { value: 'slight', label: '轻微', hint: '' },
      { value: 'strong', label: '明显', hint: '' },
    ],
  },
  {
    suffix: 'Press',
    prefix: 'press',
    config: 'press',
    title: '底部压痕',
    description: '纸面底部压暗，模拟被按住的地方。',
    default: 'on',
    options: [
      { value: 'off', label: '关闭', hint: '' },
      { value: 'on', label: '开启', hint: '' },
    ],
  },
  {
    suffix: 'Font',
    prefix: 'font',
    config: 'fontScheme',
    title: '字体方案',
    description: '正文的字体。都是字体栈，系统缺字体时自动回退。',
    default: 'board',
    options: [
      { value: 'board', label: '便签', hint: '无衬线正文，接近手写便条' },
      { value: 'editor', label: '跟随 VS Code', hint: '用编辑器的字体设置' },
      { value: 'serif', label: '衬线', hint: '更像旧档案、报纸' },
      { value: 'mono', label: '等宽', hint: '像打字稿' },
    ],
  },
];

/** 一种便签的控件：纸张 + 图钉 + 上面那六项公共外观 */
function kindControls(
  section: string,
  keyPrefix: 'note' | 'table' | 'photo' | 'todo' | 'annotation' | 'shader',
  configPrefix: string,
  paperDefault: string,
  pinDefault: string,
  /** 这一组不提供的装饰（比如表格便签必须端正，就不给「倾斜」） */
  skip: string[] = [],
): AppearanceControl[] {
  const controls: AppearanceControl[] = [
    {
      kind: 'select',
      section,
      key: `${keyPrefix}Paper` as AppearanceKey,
      prefix: 'paper',
      config: `${configPrefix}.paper`,
      title: '纸张',
      description: '这类便签用哪种纸。',
      default: paperDefault,
      options: PAPER_OPTIONS,
    },
    {
      kind: 'select',
      section,
      key: `${keyPrefix}Pin` as AppearanceKey,
      prefix: 'pin',
      config: `${configPrefix}.pin`,
      title: '图钉风格',
      description: '这类便签顶部的做法。',
      default: pinDefault,
      options: PIN_OPTIONS,
    },
  ];

  for (const spec of KIND_DECORATIONS) {
    if (skip.includes(spec.suffix)) {
      continue;
    }
    controls.push({
      kind: 'select',
      section,
      key: `${keyPrefix}${spec.suffix}` as AppearanceKey,
      prefix: spec.prefix,
      config: `${configPrefix}.${spec.config}`,
      title: spec.title,
      description: spec.description,
      default: spec.default,
      options: spec.options,
    });
  }

  return controls;
}

/**
 * 唯一的事实来源：设置项、控件、默认值、CSS 名全部由这张表派生。
 */
export const APPEARANCE_CONTROLS: AppearanceControl[] = [
  ...kindControls('便签', 'note', 'note', 'note', 'pin'),
  {
    kind: 'range',
    section: '便签',
    key: 'noteTextOffset',
    cssVar: '--text-offset',
    config: 'note.textOffset',
    title: '文字下移',
    description: '便签顶部留出的空白，文字整体往下挪（三种便签共用）。',
    min: 0,
    max: 40,
    step: 2,
    unit: 'px',
    default: 14,
  },
  ...kindControls('表格便签', 'table', 'table', 'note', 'pin', ['Rotate']),
  {
    kind: 'range',
    section: '表格便签',
    key: 'noteTableMaxW',
    config: 'note.tableMaxWidth',
    title: '最大宽度',
    description: '表格便签最多长到这么宽，再宽就出现横向滚动条。',
    min: 240,
    max: 960,
    step: 20,
    unit: 'px',
    cssVar: '--table-note-max-w',
    default: 460,
  },
  {
    kind: 'range',
    section: '表格便签',
    key: 'noteTableMaxH',
    config: 'note.tableMaxHeight',
    title: '最大高度',
    description: '表格便签最多长到这么高，再高就出现纵向滚动条。',
    min: 160,
    max: 800,
    step: 20,
    unit: 'px',
    cssVar: '--table-note-max-h',
    default: 380,
  },
  ...kindControls('图片便签', 'photo', 'photo', 'photo', 'tape'),
  {
    kind: 'range',
    section: '图片便签',
    key: 'notePhotoMaxW',
    config: 'note.photoMaxWidth',
    title: '图片最大宽度',
    description: '图片显示的最大宽度（世界单位）；比它小的图保持原尺寸。',
    min: 240,
    max: 720,
    step: 20,
    unit: 'px',
    cssVar: '--photo-note-max-w',
    default: 420,
  },
  ...kindControls('待办便签', 'todo', 'todo', 'note', 'pin'),
  ...kindControls('注释便签', 'annotation', 'annotation', 'note', 'pin'),
  ...kindControls('着色器便签（实验性）', 'shader', 'shader', 'note', 'pin'),
  {
    kind: 'select',
    section: '便签动效',
    key: 'motionLevel',
    prefix: 'motion',
    config: 'motion.level',
    title: '动效等级',
    description: '便签拖拽/落下时的动画强度。低 = 只放大与回弹；中 = 再加绕图钉的摆动与更重的投影。',
    default: 'low',
    hidden: true,
    options: [
      { value: 'low', label: '低', hint: '拿起放大 + 松手回弹（现在的效果）' },
      { value: 'mid', label: '中', hint: '再加绕图钉的摆动、更重的投影' },
      { value: 'high', label: '高', hint: '在中档基础上用四角弹簧弯曲整张纸，文字会跟着弯' },
      { value: 'extreme', label: '极高', hint: '高 + 下缘卷起的纸面（轮廓、明暗、投影三件事一起做）' },
    ],
  },
  {
    kind: 'color',
    section: '背景',
    key: 'bgColor',
    config: 'background.color',
    title: '纯色',
    description: '画布的底色。',
    default: '#23262d',
  },
  {
    kind: 'select',
    section: '背景',
    key: 'bgTexture',
    prefix: 'bg',
    config: 'background.texture',
    title: '纹理',
    description: '叠在底色上的噪声，避免纯色太刺眼。',
    default: 'none',
    options: [
      { value: 'none', label: '无', hint: '只有纯色' },
      { value: 'grain', label: '颗粒', hint: '细密噪点，像纸张的纤维' },
      { value: 'fiber', label: '纤维', hint: '横向细纹，像牛皮纸' },
      { value: 'speckle', label: '斑驳', hint: '几团很淡的明暗，像旧纸' },
      { value: 'wood', label: '木纹', hint: '顺纹的深浅条纹 + 细颗粒' },
      { value: 'cork', label: '软木', hint: '碎粒压制的公告板，无方向性' },
    ],
  },
  {
    kind: 'range',
    section: '背景',
    key: 'bgTextureSize',
    config: 'background.textureSize',
    title: '纹理大小',
    description: '纹理的重复周期，越大颗粒越粗。',
    min: 16,
    max: 256,
    step: 4,
    unit: 'px',
    default: 16,
  },
  {
    kind: 'select',
    section: '背景',
    key: 'bgGrid',
    prefix: 'grid',
    config: 'background.grid',
    title: '网格',
    description: '网格线的线型（与办公软件的边框线型同名）。',
    default: 'dotted',
    options: [
      { value: 'none', label: '无', hint: '不画网格' },
      { value: 'solid', label: '实线', hint: '' },
      { value: 'dashed', label: '虚线', hint: '' },
      { value: 'dotted', label: '点线', hint: '由点组成' },
      { value: 'dashDot', label: '点划线', hint: '长划线 + 点' },
      { value: 'dashDotDot', label: '双点划线', hint: '长划线 + 两个点' },
    ],
  },
  {
    kind: 'range',
    section: '背景',
    key: 'bgGridSize',
    config: 'background.gridSize',
    title: '网格大小',
    description: '一个格子的边长（世界单位，会随画板缩放）。',
    min: 32,
    max: 384,
    step: 4,
    unit: 'px',
    default: 32,
  },
  {
    kind: 'range',
    section: '背景',
    key: 'bgGridWidth',
    config: 'background.gridWidth',
    title: '网格粗细',
    description: '网格线的宽度（世界单位，会随画板缩放）。',
    min: 1,
    max: 6,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'range',
    section: '背景',
    key: 'bgGridDepth',
    config: 'background.gridDepth',
    title: '网格深浅',
    description: '网格线的颜色深度，0 几乎看不见、100 最重。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 35,
  },
  {
    kind: 'range',
    section: '标题',
    key: 'titleWidth',
    config: 'title.width',
    title: '宽度',
    description: '标题栏的宽度；高度随文字大小和行数自动变化。',
    min: 120,
    max: 720,
    step: 20,
    unit: 'px',
    default: 320,
  },
  {
    kind: 'select',
    section: '标题',
    key: 'titleAlign',
    prefix: 'title-align',
    config: 'title.align',
    title: '对齐',
    description: '标题文字在框内的对齐方式。',
    default: 'center',
    options: [
      { value: 'left', label: '左对齐', hint: '' },
      { value: 'center', label: '居中', hint: '' },
    ],
  },
  {
    kind: 'range',
    section: '标题',
    key: 'titleSize',
    config: 'title.size',
    title: '文字大小',
    description: '标题文字的字号。',
    min: 10,
    max: 40,
    step: 2,
    unit: 'px',
    default: 16,
  },
  {
    kind: 'select',
    section: '标题',
    key: 'titleBorder',
    prefix: 'title-border',
    config: 'title.border',
    title: '边框形态',
    description: '标题栏四周的边框样式。',
    default: 'topBottom',
    options: [
      { value: 'topBottom', label: '上下边框', hint: '只有上下两条' },
      { value: 'box', label: '包围边框', hint: '四周都包起来' },
      { value: 'none', label: '无边框', hint: '只剩中间的半透明区域' },
    ],
  },
  {
    kind: 'color',
    section: '标题',
    key: 'titleColor',
    config: 'title.color',
    title: '边框颜色',
    description: '边框的主色，材质会在这个颜色上做明暗。',
    default: '#9aa0a6',
  },
  {
    kind: 'select',
    section: '标题',
    key: 'titleMaterial',
    prefix: 'title-mat',
    config: 'title.material',
    title: '边框质感',
    description: '边框的材质效果。',
    default: 'metal',
    options: [
      { value: 'metal', label: '金属', hint: '高光与暗边交替，像拉丝金属' },
      { value: 'wood', label: '木纹', hint: '顺纹的深浅条纹' },
      { value: 'ceramic', label: '陶瓷', hint: '柔和高光，表面温润' },
    ],
  },
  {
    kind: 'range',
    section: '标题',
    key: 'titleOpacity',
    config: 'title.opacity',
    title: '文字区透明',
    description: '中间文字区域的半透明程度，0 完全透明、100 完全不透明。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'select',
    section: '标题',
    key: 'titleCollapsed',
    prefix: 'collapsed',
    config: 'title.collapsed',
    title: '默认状态',
    description: '收起后标题栏只露出一条窄边，鼠标移上去会滑下来展开。',
    default: 'expanded',
    options: [
      { value: 'expanded', label: '展开', hint: '打开文件时完整显示标题栏' },
      { value: 'collapsed', label: '收起', hint: '只露出底边，悬停时展开' },
    ],
  },
  {
    kind: 'select',
    section: '裸图钉',
    key: 'barePinStyle',
    prefix: 'bare',
    config: 'barePin.style',
    title: '图钉样式',
    description: '不依附便签的图钉；以后绳子会挂在它们身上。',
    default: 'round',
    options: [
      { value: 'round', label: '圆头', hint: '复用便签的圆头图钉' },
      { value: 'thumbtack', label: '平头', hint: '复用便签的平头图钉' },
    ],
  },
  {
    kind: 'select',
    section: '绳子（默认）',
    key: 'ropeStyle',
    prefix: 'rope',
    config: 'rope.style',
    title: '绳子样式',
    description: '新建绳子时用的默认样式；单条绳子可以在文件里单独指定。',
    default: 'braid',
    options: [
      { value: 'braid', label: '编织麻绳', hint: '两色斜纹交替，像麻绳' },
      { value: 'ribbon', label: '条带', hint: '一条实心带子，边缘有明暗' },
      { value: 'chain', label: '锁链', hint: '一节一节的链环' },
      { value: 'cable', label: '线缆', hint: '光滑圆柱，辅色在表面走一条线' },
      { value: 'twisted', label: '双绞线', hint: '半透明外壳里两股线缠绕' },
      { value: 'tape', label: '彩带', hint: '金属光泽的宽条，辅色带缠绕' },
      { value: 'line', label: '线（实线）', hint: '纯主色的一条实线' },
      { value: 'dash', label: '线（虚线）', hint: '纯主色，按疏密断开' },
      { value: 'double', label: '线（双线）', hint: '两条平行的主色线' },
      { value: 'duoLine', label: '线（双色实线）', hint: '主色与辅色一段一段交替' },
      { value: 'duoDash', label: '线（双色虚线）', hint: '交替配色，每段再断开' },
      { value: 'duoDouble', label: '线（双色双实线）', hint: '两条平行的双色线' },
      { value: 'duoDoubleDash', label: '线（双色双虚线）', hint: '两条平行的双色虚线' },
    ],
  },
  {
    kind: 'color',
    section: '绳子（默认）',
    key: 'ropeColor',
    config: 'rope.color',
    title: '主色调',
    description: '绳子的底色。',
    default: '#b98b5e',
  },
  {
    kind: 'color',
    section: '绳子（默认）',
    key: 'ropeAccent',
    config: 'rope.accent',
    title: '辅色调',
    description: '编织的另一股颜色，或条带的暗边。',
    default: '#7a5232',
  },
  {
    kind: 'range',
    section: '绳子（默认）',
    key: 'ropeWidth',
    config: 'rope.width',
    title: '粗细',
    description: '绳子的宽度（世界单位，会随画板缩放）。',
    min: 2,
    max: 20,
    step: 1,
    unit: 'px',
    default: 5,
  },
  {
    kind: 'select',
    section: '绳子（默认）',
    key: 'ropePhysics',
    prefix: 'phys',
    config: 'rope.physics',
    title: '抖动',
    description: '拖动图钉时绳子怎么跟着晃。无 = 完全解析、最省。',
    default: 'spring',
    options: [
      { value: 'none', label: '无', hint: '刚性跟随，没有惯性' },
      { value: 'spring', label: '阻尼弹簧', hint: '整根绳子像一根弹簧，被拽时抖两下' },
      { value: 'chain', label: '质点链', hint: '切成小段逐段模拟，抖动会沿着绳子传' },
    ],
  },
  {
    kind: 'select',
    section: '编织麻绳',
    key: 'ropeCurve',
    prefix: 'curve',
    config: 'braid.curve',
    title: '下垂曲线',
    description: '绳子在中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实绳子在重力下的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '编织麻绳',
    key: 'ropeSag',
    config: 'braid.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂，越大越松垮。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '编织麻绳',
    key: 'ropeRough',
    config: 'braid.rough',
    title: '毛糙度',
    description: '用 feTurbulence 位移做出麻纤维的毛边，0 为光滑。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 35,
  },
  {
    kind: 'select',
    section: '编织麻绳',
    key: 'ropeShadow',
    prefix: 'shadow',
    config: 'braid.shadow',
    title: '阴影',
    description: '绳子在板子上投下的影子。',
    default: 'soft',
    options: [
      { value: 'none', label: '无', hint: '不画影子' },
      { value: 'soft', label: '有', hint: '偏移的柔和描边' },
    ],
  },
  {
    kind: 'select',
    section: '条带',
    key: 'ribbonCurve',
    prefix: 'ribbon',
    config: 'ribbon.curve',
    title: '下垂曲线',
    description: '条带中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '条带',
    key: 'ribbonSag',
    config: 'ribbon.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '条带',
    key: 'ribbonGloss',
    config: 'ribbon.gloss',
    title: '光泽度',
    description: '沿条带边缘打多少高光；越大越亮、扭转感越明显。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '条带',
    key: 'ribbonTwist',
    config: 'ribbon.twist',
    title: '扭转幅度',
    description: '带子被拧过的程度：0 是平直的一条，越大宽窄与明暗的变化越明显。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'select',
    section: '条带',
    key: 'ribbonShadow',
    prefix: 'shadow',
    config: 'ribbon.shadow',
    title: '阴影',
    description: '绳子在板子上投下的影子。',
    default: 'soft',
    options: [
      { value: 'none', label: '无', hint: '不画影子' },
      { value: 'soft', label: '有', hint: '偏移的柔和描边' },
    ],
  },
  {
    kind: 'select',
    section: '锁链',
    key: 'chainCurve',
    prefix: 'chain',
    config: 'chain.curve',
    title: '下垂曲线',
    description: '锁链中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '锁链',
    key: 'chainSag',
    config: 'chain.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'select',
    section: '锁链',
    key: 'chainShadow',
    prefix: 'shadow',
    config: 'chain.shadow',
    title: '阴影',
    description: '锁链有环，影子要用 feDropShadow 跟着环的轮廓走。',
    default: 'drop',
    options: [
      { value: 'none', label: '无', hint: '不画影子' },
      { value: 'drop', label: '有', hint: '按链环轮廓投影（feDropShadow）' },
    ],
  },
  {
    kind: 'select',
    section: '线缆',
    key: 'cableCurve',
    prefix: 'cable',
    config: 'cable.curve',
    title: '下垂曲线',
    description: '线缆中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '线缆',
    key: 'cableSag',
    config: 'cable.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '线缆',
    key: 'cableGloss',
    config: 'cable.gloss',
    title: '表面光泽',
    description: '圆柱面上的高光强度；越大越像塑料/橡胶外皮。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 55,
  },
  {
    kind: 'select',
    section: '线缆',
    key: 'cableShadow',
    prefix: 'shadow',
    config: 'cable.shadow',
    title: '阴影',
    description: '线缆的投影。',
    default: 'soft',
    options: [
      { value: 'none', label: '无', hint: '不画影子' },
      { value: 'soft', label: '有', hint: '偏移的柔和描边' },
    ],
  },
  {
    kind: 'select',
    section: '双绞线',
    key: 'twistedCurve',
    prefix: 'twisted',
    config: 'twisted.curve',
    title: '下垂曲线',
    description: '双绞线中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '双绞线',
    key: 'twistedSag',
    config: 'twisted.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '双绞线',
    key: 'twistedPitch',
    config: 'twisted.pitch',
    title: '缠绕密度',
    description: '两股线缠绕的圈数；越大越密。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 55,
  },
  {
    kind: 'select',
    section: '双绞线',
    key: 'twistedShadow',
    prefix: 'shadow',
    config: 'twisted.shadow',
    title: '阴影',
    description: '双绞线的投影。',
    default: 'soft',
    options: [
      { value: 'none', label: '无', hint: '不画影子' },
      { value: 'soft', label: '有', hint: '偏移的柔和描边' },
    ],
  },
  {
    kind: 'select',
    section: '彩带',
    key: 'tapeCurve',
    prefix: 'tape',
    config: 'tape.curve',
    title: '下垂曲线',
    description: '彩带中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '彩带',
    key: 'tapeSag',
    config: 'tape.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '彩带',
    key: 'tapeGloss',
    config: 'tape.gloss',
    title: '金属光泽',
    description: '带子表面的反光强度，柔过的锡箔那种不均匀的光。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 55,
  },
  {
    kind: 'select',
    section: '彩带',
    key: 'tapeShadow',
    prefix: 'shadow',
    config: 'tape.shadow',
    title: '阴影',
    description: '彩带的投影。',
    default: 'soft',
    options: [
      { value: 'none', label: '无', hint: '不画影子' },
      { value: 'soft', label: '有', hint: '偏移的柔和描边' },
    ],
  },
  {
    kind: 'select',
    section: '线',
    key: 'lineCurve',
    prefix: 'line',
    config: 'line.curve',
    title: '下垂曲线',
    description: '简单线中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '线',
    key: 'lineSag',
    config: 'line.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '线',
    key: 'lineDash',
    config: 'line.dash',
    title: '虚线疏密',
    description: '只对虚线生效；越大每一段越长、间隔越大。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'select',
    section: '双色线',
    key: 'duoCurve',
    prefix: 'duo',
    config: 'duo.curve',
    title: '下垂曲线',
    description: '双色线中段下垂的数学形状。',
    default: 'catenary',
    options: [
      { value: 'catenary', label: '悬链线', hint: '真实悬挂的形状' },
      { value: 'parabola', label: '抛物线', hint: '更规整的对称下垂' },
    ],
  },
  {
    kind: 'range',
    section: '双色线',
    key: 'duoSag',
    config: 'duo.sag',
    title: '下垂程度',
    description: '0 表示绷直不下垂。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '双色线',
    key: 'duoPeriod',
    config: 'duo.period',
    title: '交替周期',
    description: '一个主色段 + 一个辅色段有多长；越大条纹越宽。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 45,
  },
  {
    kind: 'range',
    section: '双色线',
    key: 'duoSlant',
    config: 'duo.slant',
    title: '分段倾斜',
    description: '0 = 一段段矩形拼接；越大每段越像朝前倾斜的平行四边形。',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 0,
  },
  {
    kind: 'select',
    section: '默认箭头',
    key: 'arrowStyle',
    prefix: 'arrow',
    config: 'arrow.style',
    title: '绳子种类',
    description: '右键「新建箭头」时用的绳子样式。',
    default: 'line',
    options: [
      { value: 'braid', label: '编织麻绳', hint: '两色斜纹交替，像麻绳' },
      { value: 'ribbon', label: '条带', hint: '一条实心带子，边缘有明暗' },
      { value: 'chain', label: '锁链', hint: '一节一节的链环' },
      { value: 'cable', label: '线缆', hint: '光滑圆柱，辅色在表面走一条线' },
      { value: 'twisted', label: '双绞线', hint: '半透明外壳里两股线缠绕' },
      { value: 'tape', label: '彩带', hint: '金属光泽的宽条，辅色带缠绕' },
      { value: 'line', label: '线（实线）', hint: '纯主色的一条实线' },
      { value: 'dash', label: '线（虚线）', hint: '纯主色，按疏密断开' },
      { value: 'double', label: '线（双线）', hint: '两条平行的主色线' },
      { value: 'duoLine', label: '线（双色实线）', hint: '主色与辅色一段一段交替' },
      { value: 'duoDash', label: '线（双色虚线）', hint: '交替配色，每段再断开' },
      { value: 'duoDouble', label: '线（双色双实线）', hint: '两条平行的双色线' },
      { value: 'duoDoubleDash', label: '线（双色双虚线）', hint: '两条平行的双色虚线' },
    ],
  },
  {
    kind: 'color',
    section: '默认箭头',
    key: 'arrowColor',
    config: 'arrow.color',
    title: '主色',
    description: '箭头绳子的主色。',
    default: '#d24b4b',
  },
  {
    kind: 'color',
    section: '默认箭头',
    key: 'arrowAccent',
    config: 'arrow.accent',
    title: '辅色',
    description: '箭头绳子的辅色。',
    default: '#4a8ad2',
  },
  {
    kind: 'range',
    section: '默认箭头',
    key: 'arrowWidth',
    config: 'arrow.width',
    title: '粗细',
    description: '箭头绳子的粗细。',
    min: 1,
    max: 40,
    step: 1,
    unit: 'px',
    default: 8,
  },
  {
    kind: 'select',
    section: '默认箭头',
    key: 'arrowHead',
    prefix: 'arrow-head',
    config: 'arrow.head',
    title: '绳头',
    description: '箭头起点那一端的形状。',
    default: 'triangleFill',
    options: ROPE_END_OPTIONS,
  },  {
    kind: 'select',
    section: '默认箭头',
    key: 'arrowTail',
    prefix: 'arrow-tail',
    config: 'arrow.tail',
    title: '绳尾',
    description: '箭头终点那一端的形状。',
    default: 'chevron',
    options: ROPE_END_OPTIONS,
  },
  {
    kind: 'color',
    section: '幽灵箭头',
    key: 'ghostArrowColor',
    config: 'ghostArrow.color',
    title: '颜色',
    description: '幽灵箭头的颜色；只在灯泡打开时显示。',
    default: '#8b5cf6',
    hidden: true,
  },
  {
    kind: 'range',
    section: '幽灵箭头',
    key: 'ghostArrowWidth',
    config: 'ghostArrow.width',
    title: '宽度',
    description: '幽灵箭头的线宽。',
    min: 2,
    max: 40,
    step: 1,
    unit: 'px',
    default: 10,
    hidden: true,
  },
  {
    kind: 'select',
    section: '便签选中效果',
    key: 'noteSelectionStyle',
    prefix: 'note-sel',
    config: 'note.selection',
    title: '样式',
    description: '便签被选中时怎么标出来。',
    default: 'ring',
    options: [
      { value: 'ring', label: '光圈', hint: '沿边缘发光的一圈' },
      { value: 'dash', label: '虚线框', hint: '一圈虚线描边' },
      { value: 'brackets', label: '四角括号', hint: '四个角上的直角括号' },
      { value: 'pulse', label: '呼吸闪烁', hint: '光圈缓慢明暗呼吸' },
      { value: 'march', label: '流动虚线框', hint: '虚线沿边缘持续流动' },
      { value: 'sketch', label: '手绘圈', hint: '选中的瞬间像笔一样绕一圈' },
      { value: 'scan', label: '扫描线扫过', hint: '一道光带反复扫过' },
      { value: 'flow', label: '描边流光', hint: '一束光沿着边缘流动' },
      { value: 'focus', label: '聚焦箭头', hint: '一圈箭头有节奏地指向便签' },
    ],
  },
  {
    kind: 'color',
    section: '便签选中效果',
    key: 'noteSelectionColor',
    config: 'note.selectionColor',
    title: '颜色',
    description: '便签选中光圈的颜色。',
    default: '#ffd666',
  },
  {
    kind: 'range',
    section: '便签选中效果',
    key: 'noteSelectionWidth',
    config: 'note.selectionWidth',
    title: '厚度',
    description: '光圈 / 虚线 / 括号线条的粗细。',
    min: 1,
    max: 8,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'range',
    section: '便签选中效果',
    key: 'noteSelectionOffset',
    config: 'note.selectionOffset',
    title: '外圈距离',
    description: '选中效果离便签边缘有多远。',
    min: 0,
    max: 16,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'select',
    section: '绳子选中效果',
    key: 'ropeSelectionStyle',
    prefix: 'rope-sel',
    config: 'rope.selection',
    title: '样式',
    description: '绳子被选中时怎么标出来。',
    default: 'ring',
    options: [
      { value: 'ring', label: '光圈', hint: '沿绳子轮廓发光' },
      { value: 'pulse', label: '呼吸闪烁', hint: '光晕缓慢明暗呼吸' },
      { value: 'scan', label: '扫描线扫过', hint: '一道光带沿绳子扫过' },
      { value: 'flow', label: '描边流光', hint: '一束光沿着绳子流动' },
    ],
  },
  {
    kind: 'color',
    section: '绳子选中效果',
    key: 'ropeSelectionColor',
    config: 'rope.selectionColor',
    title: '颜色',
    description: '绳子选中光圈的颜色。',
    default: '#ffd666',
  },
  {
    kind: 'range',
    section: '绳子选中效果',
    key: 'ropeSelectionWidth',
    config: 'rope.selectionWidth',
    title: '厚度',
    description: '光晕 / 括号线条的粗细（光晕越大越粗）。',
    min: 1,
    max: 8,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'range',
    section: '绳子选中效果',
    key: 'ropeSelectionOffset',
    config: 'rope.selectionOffset',
    title: '外圈距离',
    description: '光晕往外扩的距离（括号不受影响）。',
    min: 0,
    max: 16,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'select',
    section: '裸图钉选中效果',
    key: 'pinSelectionStyle',
    prefix: 'pin-sel',
    config: 'pin.selection',
    title: '样式',
    description: '裸图钉被选中时怎么标出来。',
    default: 'ring',
    options: [
      { value: 'ring', label: '光圈', hint: '沿图钉轮廓发光' },
      { value: 'pulse', label: '呼吸闪烁', hint: '光晕缓慢明暗呼吸' },
    ],
  },
  {
    kind: 'color',
    section: '裸图钉选中效果',
    key: 'pinSelectionColor',
    config: 'pin.selectionColor',
    title: '颜色',
    description: '裸图钉选中光圈的颜色。',
    default: '#ffd666',
  },
  {
    kind: 'range',
    section: '裸图钉选中效果',
    key: 'pinSelectionWidth',
    config: 'pin.selectionWidth',
    title: '厚度',
    description: '光晕 / 括号线条的粗细。',
    min: 1,
    max: 8,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'range',
    section: '裸图钉选中效果',
    key: 'pinSelectionOffset',
    config: 'pin.selectionOffset',
    title: '外圈距离',
    description: '选中效果离图钉有多远。',
    min: 0,
    max: 16,
    step: 1,
    unit: 'px',
    default: 2,
  },
  {
    kind: 'range',
    section: '标签',
    key: 'tagLength',
    config: 'tag.length',
    title: '标签长度',
    description: '贴在便签边缘的短窄条有多长；文字超出这个长度就显示省略号。',
    min: 40,
    max: 160,
    step: 4,
    unit: 'px',
    cssVar: '--tag-w',
    default: 88,
  },
  {
    kind: 'range',
    section: '标签',
    key: 'tagThickness',
    config: 'tag.height',
    title: '标签厚度',
    description: '短窄条有多宽（垂直于贴边方向）。',
    min: 16,
    max: 36,
    step: 2,
    unit: 'px',
    cssVar: '--tag-h',
    default: 22,
  },
  {
    kind: 'range',
    section: '标签',
    key: 'tagGap',
    config: 'tag.gap',
    title: '标签间隔',
    description: '同一条边上相邻两个标签之间的空隙。',
    min: 0,
    max: 8,
    step: 1,
    unit: 'px',
    default: 6,
  },
  {
    kind: 'select',
    section: '标签',
    key: 'tagAlignLeft',
    prefix: 'tag-align-left',
    config: 'tag.alignLeft',
    title: '左侧对齐',
    description: '贴在左边的标签，文字怎么对齐。',
    default: 'center',
    cssVar: '--tag-align-left',
    cssValues: { left: 'left', center: 'center', right: 'right' },
    options: [
      { value: 'left', label: '左对齐', hint: '' },
      { value: 'center', label: '居中', hint: '' },
      { value: 'right', label: '右对齐', hint: '' },
    ],
  },
  {
    kind: 'select',
    section: '标签',
    key: 'tagAlignRight',
    prefix: 'tag-align-right',
    config: 'tag.alignRight',
    title: '右侧对齐',
    description: '贴在右边的标签，文字怎么对齐。',
    default: 'center',
    cssVar: '--tag-align-right',
    cssValues: { left: 'left', center: 'center', right: 'right' },
    options: [
      { value: 'left', label: '左对齐', hint: '' },
      { value: 'center', label: '居中', hint: '' },
      { value: 'right', label: '右对齐', hint: '' },
    ],
  },
  {
    kind: 'select',
    section: '标签',
    key: 'tagAlignBottom',
    prefix: 'tag-align-bottom',
    config: 'tag.alignBottom',
    title: '下侧对齐',
    description: '贴在下边的标签，文字沿条子方向怎么对齐（左 = 靠近便签的那一端）。',
    default: 'center',
    cssVar: '--tag-align-bottom',
    // 竖排条子的行内方向是上→下，所以物理的左右要换成 start / end
    cssValues: { left: 'start', center: 'center', right: 'end' },
    options: [
      { value: 'left', label: '左对齐', hint: '靠上（靠近便签的一端）' },
      { value: 'center', label: '居中', hint: '' },
      { value: 'right', label: '右对齐', hint: '靠下' },
    ],
  },
  {
    kind: 'select',
    section: '标签',
    key: 'tagShape',
    prefix: 'tag-shape',
    config: 'tag.shape',
    title: '标签形状',
    description: '短窄条外端的形状：圆角、直角，或者索引贴常见的尖头和燕尾。',
    default: 'round',
    cssVar: '--tag-radius',
    cssValues: { round: '3px', square: '0px', triangle: '0px', swallowtail: '0px' },
    options: [
      { value: 'round', label: '圆角', hint: '' },
      { value: 'square', label: '直角', hint: '' },
      { value: 'triangle', label: '三角尖形', hint: '外端收成一个尖' },
      { value: 'swallowtail', label: '燕尾形', hint: '外端开一个 V 形缺口' },
    ],
  },
  {
    kind: 'color',
    section: '手绘',
    key: 'inkColor1',
    config: 'ink.color1',
    title: '默认笔色 1',
    description: '手绘工具条色板里的第 1 个颜色。',
    default: '#2b2b2b',
  },
  {
    kind: 'color',
    section: '手绘',
    key: 'inkColor2',
    config: 'ink.color2',
    title: '默认笔色 2',
    description: '手绘工具条色板里的第 2 个颜色。',
    default: '#c0392b',
  },
  {
    kind: 'color',
    section: '手绘',
    key: 'inkColor3',
    config: 'ink.color3',
    title: '默认笔色 3',
    description: '手绘工具条色板里的第 3 个颜色。',
    default: '#2d7dd2',
  },
  {
    kind: 'color',
    section: '手绘',
    key: 'inkColor4',
    config: 'ink.color4',
    title: '默认笔色 4',
    description: '手绘工具条色板里的第 4 个颜色。',
    default: '#2e8b57',
  },
  {
    kind: 'color',
    section: '手绘',
    key: 'inkColor5',
    config: 'ink.color5',
    title: '默认笔色 5',
    description: '手绘工具条色板里的第 5 个颜色。',
    default: '#d4a017',
  },
  {
    kind: 'color',
    section: '手绘',
    key: 'inkColor6',
    config: 'ink.color6',
    title: '默认笔色 6',
    description: '手绘工具条色板里的第 6 个颜色。',
    default: '#8e44ad',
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
    } else if (control.kind === 'range') {
      result[control.key] =
        typeof raw === 'number' && Number.isFinite(raw)
          ? Math.min(Math.max(raw, control.min), control.max)
          : control.default;
    } else {
      result[control.key] = typeof raw === 'string' && HEX.test(raw) ? raw.toLowerCase() : control.default;
    }
  }

  return result;
}

/** 画板便签需要的全部装饰 class（只来自枚举型设置） */
/** 一张便签的全部外观 class（纸张、图钉、位置、阴影、倾斜、卷边、压痕、字体） */
export interface NoteStyle {
  paper: string;
  pin: string;
  pos: string;
  shadow: string;
  rotate: string;
  press: string;
  font: string;
}

/** 每种便签各自的外观，页面按 kind 取用 */
export function noteStyles(appearance: Appearance): Record<
  'text' | 'table' | 'photo' | 'todo' | 'annotation' | 'shader',
  NoteStyle
> {
  const of = (paper: string, pin: string, pos: string, shadow: string, rotate: string, press: string, font: string): NoteStyle => ({
    paper,
    pin,
    pos,
    shadow,
    rotate,
    press,
    font,
  });

  return {
    text: of(
      String(appearance.notePaper),
      String(appearance.notePin),
      String(appearance.notePos),
      String(appearance.noteShadow),
      String(appearance.noteRotate),
      String(appearance.notePress),
      String(appearance.noteFont),
    ),
    table: of(
      String(appearance.tablePaper),
      String(appearance.tablePin),
      String(appearance.tablePos),
      String(appearance.tableShadow),
      // 表格便签必须端正：这一组没有「倾斜」设置
      'none',
      String(appearance.tablePress),
      String(appearance.tableFont),
    ),
    photo: of(
      String(appearance.photoPaper),
      String(appearance.photoPin),
      String(appearance.photoPos),
      String(appearance.photoShadow),
      String(appearance.photoRotate),
      String(appearance.photoPress),
      String(appearance.photoFont),
    ),
    todo: of(
      String(appearance.todoPaper),
      String(appearance.todoPin),
      String(appearance.todoPos),
      String(appearance.todoShadow),
      String(appearance.todoRotate),
      String(appearance.todoPress),
      String(appearance.todoFont),
    ),
    annotation: of(
      String(appearance.annotationPaper),
      String(appearance.annotationPin),
      String(appearance.annotationPos),
      String(appearance.annotationShadow),
      String(appearance.annotationRotate),
      String(appearance.annotationPress),
      String(appearance.annotationFont),
    ),
    shader: of(
      String(appearance.shaderPaper),
      String(appearance.shaderPin),
      String(appearance.shaderPos),
      String(appearance.shaderShadow),
      String(appearance.shaderRotate),
      String(appearance.shaderPress),
      String(appearance.shaderFont),
    ),
  };
}

/** 便签的全部 class：每种便签用自己的那一份 */
export function noteStyleClasses(style: NoteStyle): string[] {
  return [
    `note--paper-${style.paper}`,
    `note--pin-${style.pin}`,
    `note--pos-${style.pos}`,
    `note--shadow-${style.shadow}`,
    `note--rotate-${style.rotate}`,
    `note--press-${style.press}`,
    `note--font-${style.font}`,
  ];
}

/** 画板便签需要的 CSS 变量（来自带 cssVar 的数值型设置） */
/** 「字体方案」的四套字体栈；缺字体时按栈顺序回退 */
const MONO_STACK = 'ui-monospace, "Cascadia Code", Consolas, "Sarasa Mono SC", monospace';
const FONT_STACKS: Record<string, { body: string; mono: string }> = {
  board: {
    body:
      '"Inter", system-ui, -apple-system, "Segoe UI", "PingFang SC", ' +
      '"Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    mono: MONO_STACK,
  },
  editor: {
    body: 'var(--vscode-font-family, system-ui, sans-serif)',
    mono: 'var(--vscode-editor-font-family, ui-monospace, monospace)',
  },
  serif: {
    body:
      '"Iowan Old Style", "Palatino Linotype", Georgia, "Songti SC", SimSun, ' +
      '"Noto Serif CJK SC", serif',
    mono: MONO_STACK,
  },
  mono: {
    body: MONO_STACK,
    mono: MONO_STACK,
  },
};

/** #rrggbb → rgba(r, g, b, a) */
function hexToRgba(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) {
    return color;
  }
  const value = Number.parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function noteVars(appearance: Appearance): Record<string, string> {
  const vars: Record<string, string> = {};

  for (const control of APPEARANCE_CONTROLS) {
    if (control.kind === 'range' && control.cssVar) {
      vars[control.cssVar] = `${appearance[control.key]}${control.unit}`;
      continue;
    }
    // 下拉型也能写变量：值经过 cssValues 映射
    if (control.kind === 'select' && control.cssVar && control.cssValues) {
      const mapped = control.cssValues[String(appearance[control.key])];
      if (mapped !== undefined) {
        vars[control.cssVar] = mapped;
      }
    }
  }

  // 选中效果的厚度与外圈距离：三种对象各自一份（像素）
  const selectionSizes: Array<[string, unknown]> = [
    ['--note-sel-width', appearance.noteSelectionWidth],
    ['--note-sel-offset', appearance.noteSelectionOffset],
    ['--rope-sel-width', appearance.ropeSelectionWidth],
    ['--rope-sel-offset', appearance.ropeSelectionOffset],
    ['--pin-sel-width', appearance.pinSelectionWidth],
    ['--pin-sel-offset', appearance.pinSelectionOffset],
  ];
  for (const [name, value] of selectionSizes) {
    const size = Number(value);
    if (Number.isFinite(size)) {
      vars[name] = `${size}px`;
    }
  }

  // 选中效果的光圈颜色：实色 + 柔光，三种对象各自一份
  const selectionVars: Array<[string, unknown]> = [
    ['--note-sel', appearance.noteSelectionColor],
    ['--rope-sel', appearance.ropeSelectionColor],
    ['--pin-sel', appearance.pinSelectionColor],
  ];
  for (const [name, value] of selectionVars) {
    const color = String(value ?? '').trim();
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      vars[name] = color;
      vars[`${name}-soft`] = hexToRgba(color, 0.45);
    }
  }

  // 字体方案 → 两个变量：正文字体与等宽字体（代码、表格数字）
  const scheme = String(appearance.noteFont ?? 'board');
  const stack = FONT_STACKS[scheme] ?? FONT_STACKS.board;

  vars['--note-font-body'] = stack.body;
  vars['--note-font-mono'] = stack.mono;

  return vars;
}

export interface BoardBackground {  /** 底色 */
  color: string;
  /** 两层图片：网格瓦片、纹理 */
  image: string;
  /** 网格单元边长（世界单位） */
  gridCell: number;
  /** 纹理瓦片边长（屏幕像素） */
  textureSize: number;
}

/**
 * 画布背景：底色 + 网格瓦片 + 纹理瓦片。
 * 尺寸参数会改变瓦片的生成，所以都在这里算好，页面只负责贴上去。
 */
/**
 * 用 PNG 素材的纹理：文件名放在 media/textures/ 下。
 * 没列在这里的纹理（fiber / wood / cork）继续走 SVG 生成。
 */
export const TEXTURE_ASSETS: Record<string, string> = {
  grain: 'grain-256.png',
  speckle: 'speckle-256.png',
};

export function boardBackground(
  appearance: Appearance,
  assetUrl?: (file: string) => string,
): BoardBackground {
  const color = String(appearance.bgColor);
  const gridCell = Number(appearance.bgGridSize) || GRID_CELL;
  const textureSize = Number(appearance.bgTextureSize) || 12;

  const grid = gridImage(
    String(appearance.bgGrid),
    color,
    gridCell,
    Number(appearance.bgGridWidth) || 1,
    Number(appearance.bgGridDepth),
  );

  const style = String(appearance.bgTexture);
  const file = TEXTURE_ASSETS[style];
  const texture =
    file && assetUrl ? `url("${assetUrl(file)}")` : textureImage(style, textureSize);

  return { color, image: `${grid}, ${texture}`, gridCell, textureSize };
}

export interface TitleStyle {
  width: number;
  align: string;
  size: number;
  border: string;
  color: string;
  material: string;
  /** 0..1，文字区底色的不透明度 */
  opacity: number;
  /** 打开文件时标题栏是否收起；悬停仍然可以展开 */
  collapsed: boolean;
}

/** 标题栏的样式（不含文字，文字属于文件内容） */
export function titleStyle(appearance: Appearance): TitleStyle {
  return {
    width: Number(appearance.titleWidth),
    align: String(appearance.titleAlign),
    size: Number(appearance.titleSize),
    border: String(appearance.titleBorder),
    color: String(appearance.titleColor),
    material: String(appearance.titleMaterial),
    opacity: Math.min(Math.max(Number(appearance.titleOpacity) / 100, 0), 1),
    collapsed: appearance.titleCollapsed === 'collapsed',
  };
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
  if (!control || value === undefined) {
    if (control) {
      await vscode.workspace
        .getConfiguration(SECTION)
        .update(control.config, undefined, vscode.ConfigurationTarget.Global);
    }
    return;
  }

  if (control.kind === 'select' && typeof value !== 'string') {
    return;
  }
  if (control.kind === 'range' && typeof value !== 'number') {
    return;
  }
  if (control.kind === 'color' && (typeof value !== 'string' || !HEX.test(value))) {
    return;
  }

  await vscode.workspace
    .getConfiguration(SECTION)
    .update(control.config, value, vscode.ConfigurationTarget.Global);
}

// ---------- 内部 ----------

const HEX = /^#[0-9a-f]{6}$/i;

/** 网格：一块单元格大小的 SVG 瓦片，按线型设置 dasharray */
function gridImage(style: string, color: string, cell: number, width = 1, depth = 35): string {
  if (style === 'none' || !(style in DASH_PATTERN)) {
    return 'none';
  }

  const stroke = contrastInk(color, depth);
  const dash = DASH_PATTERN[style];
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';

  // 线宽取整再除以 2 做偏移，让线落在像素中心，缩放时不容易糊
  const strokeWidth = Math.min(6, Math.max(0.5, Number(width) || 1));
  const offset = Number.isFinite(strokeWidth) ? strokeWidth / 2 : 0.5;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="${cell}">` +
    `<g fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round">` +
    `<path d="M0 ${offset}H${cell}"${dashAttr}/>` +
    `<path d="M${offset} 0V${cell}"${dashAttr}/>` +
    `</g></svg>`;

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** 纹理：一张 size×size 的瓦片，叠在底色上 */
function textureImage(style: string, size: number): string {
  switch (style) {
    case 'grain':
      return 'url("data:image/svg+xml,' + encodeURIComponent(grainSvg(size)) + '")';
    case 'fiber':
      return `repeating-linear-gradient(0deg, rgba(255,255,255,0.035) 0 1px, transparent 1px ${size}px)`;
    case 'speckle':
      return (
        'radial-gradient(circle at 28% 32%, rgba(255,255,255,0.05) 0, transparent 38%), ' +
        'radial-gradient(circle at 72% 70%, rgba(0,0,0,0.06) 0, transparent 42%)'
      );
    case 'wood':
      return 'url("data:image/svg+xml,' + encodeURIComponent(woodTile(size)) + '")';
    case 'cork':
      return 'url("data:image/svg+xml,' + encodeURIComponent(corkTile(size)) + '")';
    default:
      return 'none';
  }
}

/** 把噪声的亮度当 alpha，并把 RGB 固定成纯黑/纯白 */
const CORK_BLACK =
  '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.33 0.33 0.33 0 0';
const CORK_WHITE =
  '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.33 0.33 0.33 0 0';

/**
 * 软木瓦片：三层。
 *   1. 深色碎粒：噪声 → 亮度转 alpha → discrete 量化成硬边小块；
 *   2. 浅色碎粒：换个种子和频率，让深浅交错；
 *   3. 低频大斑：压制时密度不均。
 * 软木是无方向的颗粒，所以这里完全不用条纹。
 */
function corkTile(size: number): string {
  const s = Math.max(size, 8);

  const speck = (id: string, frequency: number, seed: number, matrix: string, levels: string): string =>
    `<filter id="${id}" x="0" y="0" width="100%" height="100%">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="2" seed="${seed}" stitchTiles="stitch"/>` +
    `<feColorMatrix type="matrix" values="${matrix}"/>` +
    `<feComponentTransfer><feFuncA type="discrete" tableValues="${levels}"/></feComponentTransfer>` +
    `</filter>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">` +
    `<defs>` +
    speck('corkDark', 0.35, 7, CORK_BLACK, '0 0 0 0.07 0.13 0.19') +
    speck('corkLight', 0.55, 21, CORK_WHITE, '0 0 0 0.04 0.08 0.12') +
    `<filter id="corkMottle"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="1" seed="3" stitchTiles="stitch"/>` +
    `<feColorMatrix type="matrix" values="${CORK_BLACK}"/></filter>` +
    `</defs>` +
    `<rect width="${s}" height="${s}" filter="url(#corkDark)"/>` +
    `<rect width="${s}" height="${s}" filter="url(#corkLight)"/>` +
    `<rect width="${s}" height="${s}" filter="url(#corkMottle)" opacity="0.3"/>` +
    `</svg>`
  );
}

/**
 * 木纹瓦片：一组顺纹深浅带 + 两层灰度噪声（大色斑 + 纤维）。
 * 首尾的暗带透明度相同，横向拼接不会出现接缝。
 */
function woodTile(size: number): string {
  const s = Math.max(size, 8);

  const gradient =
    `<defs>` +
    `<linearGradient id="g" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0" stop-color="#000" stop-opacity="0.14"/>` +
    `<stop offset="0.22" stop-color="#000" stop-opacity="0"/>` +
    `<stop offset="0.45" stop-color="#fff" stop-opacity="0.06"/>` +
    `<stop offset="0.7" stop-color="#000" stop-opacity="0.1"/>` +
    `<stop offset="1" stop-color="#000" stop-opacity="0.14"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<rect width="${s}" height="${s}" fill="url(#g)"/>`;

  const noise = noiseRects(s, [
    [1.5 / s, 0.05], // 大色斑：打散顺纹的规律
    [8 / s, 0.035], // 纤维
  ]);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">` + gradient + noise + `</svg>`;
}

/** 颗粒：多倍频叠加，单个瓦片里就有粗/中/细三层，不容易被看出重复 */
function grainSvg(size: number): string {
  const s = Math.max(size, 8);
  const layers: Array<[number, number]> = [
    [2 / s, 0.05], // 粗：大块的明暗
    [7 / s, 0.04], // 中：纸纤维
    [18 / s, 0.03], // 细：颗粒感
  ];

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">` +
    noiseRects(s, layers) +
    `</svg>`
  );
}

/**
 * 一组灰度噪声层：每层用不同频率（互不成倍数），叠在一起后
 * 最小公倍数很大，肉眼很难认出「同一块瓦片又来了」。
 */
function noiseRects(size: number, layers: Array<[number, number]>): string {
  return layers
    .map(
      ([frequency, opacity], index) =>
        `<filter id="n${index}">` +
        `<feTurbulence type="fractalNoise" baseFrequency="${frequency.toFixed(3)}" numOctaves="1" stitchTiles="stitch"/>` +
        `<feColorMatrix type="saturate" values="0"/></filter>` +
        `<rect width="${size}" height="${size}" filter="url(#n${index})" opacity="${opacity}"/>`,
    )
    .join('');
}

/** 网格线的颜色：底色偏暗就用浅线，反之用深线 */
function contrastInk(hex: string, depth = 25): string {
  const parsed = HEX.test(hex) ? hex.slice(1) : '23262d';
  const r = parseInt(parsed.slice(0, 2), 16);
  const g = parseInt(parsed.slice(2, 4), 16);
  const b = parseInt(parsed.slice(4, 6), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  // 深浅滑块 0..100 映射到 0..0.6 的不透明度
  const amount = (Math.min(100, Math.max(0, Number(depth))) / 100) * 0.6;
  const alpha = Number.isFinite(amount) ? amount : 0.25;

  return luminance < 0.5
    ? `rgba(255, 255, 255, ${Math.round(alpha * 1000) / 1000})`
    : `rgba(0, 0, 0, ${Math.round(alpha * 1000) / 1000})`;
}

/** 颗粒纹理：一层很淡的 fractal noise（尺寸由 grainSvg 决定） */

function buildDefaults(): Appearance {
  const result = {} as Appearance;
  for (const control of APPEARANCE_CONTROLS) {
    result[control.key] = control.default;
  }
  return result;
}

/** 给绳子编辑窗口用的样式选项（顺序与面板一致） */
export function ropeStyleOptions(): Array<{ value: string; label: string }> {
  const control = APPEARANCE_CONTROLS.find((candidate) => candidate.key === 'ropeStyle');
  if (!control || control.kind !== 'select') {
    return [];
  }
  return control.options.map((option) => ({ value: option.value, label: option.label }));
}

/**
 * `.ncnote` 文件格式（v1）。
 *
 * 这个文件只做纯数据的事：解析、校验、补默认值。不 import `vscode`，
 * 所以可以直接在 Node 里单测（见 src/test/format.test.ts）。
 *
 * 设计原则：
 * 1. 所有几何量都是「世界坐标」，与屏幕尺寸、缩放无关；
 * 2. 每个字段都可缺省 —— 手写 JSON 时少写几个字段也能正常打开；
 * 3. 未知字段原样忽略，不报错，为后续版本留余地。
 */

export type NoteColor = 'yellow' | 'pink' | 'blue' | 'green' | 'purple' | 'gray';

export interface BoardCamera {
  /** 视野左上角的世界坐标 */
  x: number;
  y: number;
  /** 缩放倍率 */
  zoom: number;
}

/** 便签种类：普通文本（默认）、表格（按内容自适应尺寸）或图片 */
export type NoteKind = 'text' | 'table' | 'photo' | 'todo' | 'annotation' | 'shader';

/**
 * 图片便签里的图片。
 * `data` 是压缩后的「显示版本」；`full` 是预留的原始清晰度版本，
 * 目前导入时不写入，镜头放大到阈值时才会用到（见 media/ncnote.js 的 LOD）。
 */
export interface BoardImage {
  /** image/jpeg | image/png | image/webp */
  mime: string;
  /** 显示版本的像素尺寸 */
  width: number;
  height: number;
  /** 压缩后的显示版本，base64（不含 data: 前缀） */
  data: string;
  /** 原始清晰度版本（进二进制段的原图） */
  full?: { mime?: string; width: number; height: number; data: string };
  /** 便签显示宽度相对普通便签的倍数（0.5 ~ 3，默认 1） */
  scale?: number;
}

/** 附属标签贴在哪条边 */
export type NoteTagSide = 'left' | 'right' | 'bottom';

/** 便签上贴的短窄条标签 */
export interface NoteTag {
  id: string;
  text: string;
  /** 标签底色，十六进制 */
  color: string;
  side: NoteTagSide;
  /** 预留：以后可能有别的标签形态 */
  kind: 'label';
}

export const NOTE_TAG_SIDES: readonly NoteTagSide[] = ['left', 'right', 'bottom'];
export const MAX_NOTE_TAGS = 12;

/** 代码链接里的一个符号（预留给后续分析器：调用 / 类型引用 / 赋值等） */
export interface NoteCodeSymbol {
  /** 符号名 */
  name: string;
  /** 符号类型（function / class / interface / variable …，由分析器填） */
  kind: string;
  /** 引用类型（call / type / read / write …，由分析器填） */
  refType: string;
}

/** 便签指向的一段源码位置 */
export interface NoteCodeLink {
  /** 相对画板文件（或绝对路径） */
  path: string;
  /** 1-based 行号 */
  line: number;
  /** 1-based 列号 */
  column: number;
  /** 语言 id，由插件按扩展名维护 */
  language: string;
  /** 这一行/这段代码所属的外部符号（预留给分析器，暂时为空） */
  symbol: string;
  /** 这段代码涉及的符号（预留给分析器，暂时为空数组） */
  symbols: NoteCodeSymbol[];
}

/** 把任意输入收敛成合法的代码链接；不合法返回 undefined */
export function normalizeCodeLink(value: unknown): NoteCodeLink | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as {
    path?: unknown;
    line?: unknown;
    column?: unknown;
    language?: unknown;
    symbol?: unknown;
    symbols?: unknown;
  };
  if (typeof record.path !== 'string' || !record.path.trim()) {
    return undefined;
  }
  const path = record.path.trim().replace(/\\/g, '/');
  if (path.length > 512) {
    return undefined;
  }
  const line = Math.floor(Number(record.line));
  if (!Number.isFinite(line) || line < 1) {
    return undefined;
  }
  const rawColumn = Math.floor(Number(record.column));
  const column = Number.isFinite(rawColumn) && rawColumn >= 1 ? rawColumn : 1;

  const symbols: NoteCodeSymbol[] = Array.isArray(record.symbols)
    ? record.symbols
        .filter((item) => item && typeof item === 'object')
        .slice(0, 64)
        .map((item) => {
          const symbol = item as { name?: unknown; kind?: unknown; refType?: unknown };
          return {
            name: typeof symbol.name === 'string' ? symbol.name.slice(0, 200) : '',
            kind: typeof symbol.kind === 'string' ? symbol.kind.slice(0, 40) : '',
            refType: typeof symbol.refType === 'string' ? symbol.refType.slice(0, 40) : '',
          };
        })
        .filter((symbol) => symbol.name)
    : [];

  return {
    path,
    line: Math.min(line, 1_000_000),
    column: Math.min(column, 1_000_000),
    language: typeof record.language === 'string' ? record.language.slice(0, 40) : '',
    symbol: typeof record.symbol === 'string' ? record.symbol.slice(0, 200) : '',
    symbols,
  };
}

export interface BoardNote {
  /** 稳定唯一 id，后续做交互/连线时依赖它 */
  id: string;
  /** 便签左上角的世界坐标 */
  x: number;
  y: number;
  /** 宽度（像素/世界单位）；表格/图片便签按内容自适应，这里只作兜底 */
  w: number;
  color: NoteColor;
  /** 用户在拾色器里挑的纸色；空字符串表示沿用 color 对应的预设颜色 */
  tint: string;
  text: string;
  /** 表格便签顶部固定显示的一行标题；图片便签显示在图片上方 */
  title: string;
  /** 图片便签在图片下方的一行说明 */
  caption: string;
  /** 图片便签的图片 */
  image?: BoardImage;
  /** 贴在便签边缘的附属标签 */
  tags: NoteTag[];
  kind: NoteKind;
  /** 指向源码的链接（可选） */
  codeLink?: NoteCodeLink;
}

export interface BoardPin {
  /** 稳定唯一 id：以后「绳子」要靠它找到附着点 */
  id: string;
  /** 钉入点的世界坐标（就是针尖扎在纸上的那个点） */
  x: number;
  y: number;
}

export type RopeStyle =
  | 'braid'
  | 'ribbon'
  | 'chain'
  | 'cable'
  | 'twisted'
  | 'tape'
  | 'line'
  | 'dash'
  | 'double'
  | 'duoLine'
  | 'duoDash'
  | 'duoDouble'
  | 'duoDoubleDash';

/**
 * 绳子的一端：必须挂在图钉上。
 * - `pin`  → 裸图钉的 id
 * - `note` → 便签的 id，表示挂在便签顶部的图钉上（胶带/活页环这类也当作伪图钉）
 */
export interface RopeAnchor {
  kind: 'pin' | 'note';
  id: string;
}

/** 图例条目：一组示例对象的快照（与复制载荷同构） */
export interface LegendItem {
  id: string;
  name: string;
  description?: string;
  sample: {
    notes: Array<Record<string, unknown>>;
    pins: Array<Record<string, unknown>>;
    ropes: Array<Record<string, unknown>>;
    ink: Array<Record<string, unknown>>;
  };
}

/** 图例：文件的「自我协议」，随文件保存 */
export interface BoardLegend {
  collapsed: boolean;
  items: LegendItem[];
}

/** 手绘笔的种类 */
export type InkTool = 'pen' | 'marker' | 'fountain' | 'highlighter';

export const INK_TOOLS: readonly InkTool[] = ['pen', 'marker', 'fountain', 'highlighter'];

/** 一条手绘笔画：点用扁平数组存，节省一半体积 */
export interface BoardInkStroke {
  id: string;
  tool: InkTool;
  color: string;
  /** 世界坐标下的线宽 */
  width: number;
  opacity: number;
  /** [x1, y1, x2, y2, …]；荧光笔绑定便签时，坐标相对那张便签的左上角 */
  points: number[];
  /** 仅荧光笔：绑定的便签 id */
  noteId?: string;
}

/** 绳子端点的样子：无，或几种箭头 */
export type RopeEnd =
  | 'none'
  | 'chevron'
  | 'chevronIn'
  | 'triangle'
  | 'triangleFill'
  | 'diamond'
  | 'diamondFill';

export const ROPE_ENDS: readonly RopeEnd[] = [
  'none',
  'chevron',
  'chevronIn',
  'triangle',
  'triangleFill',
  'diamond',
  'diamondFill',
];

/** 端头样式的显示名，编辑窗口用 */
export const ROPE_END_LABELS: Readonly<Record<RopeEnd, string>> = {
  none: '无',
  chevron: '普通箭头',
  chevronIn: '倒普通箭头',
  triangle: '空心三角',
  triangleFill: '实心三角',
  diamond: '空心菱形',
  diamondFill: '实心菱形',
};

export interface BoardRope {
  id: string;
  from: RopeAnchor;
  to: RopeAnchor;
  /** 绳子的样式、颜色、粗细都存在文件里：它是「笔记里的一条线」，属于内容 */
  style: RopeStyle;
  color: string;
  accent: string;
  width: number;
  /** 绳头 / 绳尾：预留给「无缝变箭头」，现在只支持 none */
  head: RopeEnd;
  tail: RopeEnd;
}

/**
 * 幽灵箭头：只连接两张便签，不能自由存在。
 * 颜色/宽度是全局设置（不进外观面板），这里只存结构。
 */
export type GhostArrowShape = 'straight' | 'polyline';

export interface BoardGhostArrow {
  id: string;
  /** 起始便签 id */
  from: string;
  /** 结束便签 id */
  to: string;
  /** 默认 straight；polyline 用折线 */
  shape?: GhostArrowShape;
}

/**
 * 幽灵箭头的生成树：root 是最早生成的便签，arrows 是这棵树里的箭头 id。
 * 方向以箭头 from → to 为准，和视觉指向无关。
 */
export interface BoardGhostTree {
  root: string;
  arrows: string[];
}

/** 图标里的一个纯几何元素 */
export interface IconPart {
  tag: string;
  attrs: Record<string, string>;
}

/** 一个图标：视图盒 + 若干几何元素（全部是纯数据，不含脚本/样式/外部引用） */
export interface BoardIcon {
  viewBox: string;
  parts: IconPart[];
}

/** 图标名的规则：只用字母，和 `:name:` 的语法一致 */
export const ICON_NAME_PATTERN = /^[a-z]+$/;

const ICON_TAGS = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon']);
const ICON_ATTRS = new Set([
  'd', 'cx', 'cy', 'r', 'x', 'y', 'width', 'height', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2',
  'points', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-opacity', 'stroke-dasharray', 'opacity', 'transform',
]);

/** 白名单化：只接受纯几何元素与安全属性，形状不对返回 undefined */
export function sanitizeIcon(value: unknown): BoardIcon | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const viewBox = typeof value.viewBox === 'string' ? value.viewBox : '';
  if (!/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/.test(viewBox)) {
    return undefined;
  }

  if (!Array.isArray(value.parts)) {
    return undefined;
  }

  const parts: IconPart[] = [];
  for (const part of value.parts) {
    if (!isRecord(part) || typeof part.tag !== 'string') {
      continue;
    }
    const tag = part.tag.toLowerCase();
    if (!ICON_TAGS.has(tag) || !isRecord(part.attrs)) {
      continue;
    }

    const attrs: Record<string, string> = {};
    for (const [name, attrValue] of Object.entries(part.attrs)) {
      if (ICON_ATTRS.has(name) && typeof attrValue === 'string') {
        attrs[name] = attrValue;
      }
    }
    parts.push({ tag, attrs });
  }

  if (parts.length === 0) {
    return undefined;
  }

  return { viewBox, parts };
}

export interface Board {
  version: number;
  camera: BoardCamera;
  /** 整个笔记页的标题；空字符串表示不显示标题栏 */
  title: string;
  /** 标题的简介，悬停在标题栏上时显示；空字符串表示不显示 */
  description: string;
  notes: BoardNote[];
  /** 不依附便签的「裸图钉」，以后绳子可以挂在任意图钉上 */
  pins: BoardPin[];
  /** 绳子：两端必须挂在图钉（或便签的伪图钉）上 */
  ropes: BoardRope[];
  /** 幽灵箭头：只连接两张便签，自动从便签边缘中点连到边缘中点 */
  ghostArrows: BoardGhostArrow[];
  /** 幽灵箭头的生成森林；由 ghostArrows 派生，删除后重新计算 */
  ghostTrees: BoardGhostTree[];
  ink: BoardInkStroke[];
  legend: BoardLegend;
  /**
   * 文件内嵌的图标表（`:name:` 用）。
   * 内置图标来自 media/icons，这里只存用户自定义的，用来让文件自包含。
   */
  icons: Record<string, BoardIcon>;
}

export const FORMAT_VERSION = 1;
export const DEFAULT_NOTE_WIDTH = 220;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
/** 防御性上限：避免一个坏文件把编辑器卡死 */
export const MAX_NOTES = 2000;
export const MAX_PINS = 2000;
export const MAX_ROPES = 1000;
export const MAX_GHOST_ARROWS = 1000;
export const ROPE_STYLES: readonly RopeStyle[] = [
  'braid',
  'ribbon',
  'chain',
  'cable',
  'twisted',
  'tape',
  'line',
  'dash',
  'double',
  'duoLine',
  'duoDash',
  'duoDouble',
  'duoDoubleDash',
];
/** 绳子缺省值：外观面板里「绳子（默认）」的默认值与此保持一致 */
export const DEFAULT_ROPE_STYLE: RopeStyle = 'braid';
export const DEFAULT_ROPE_COLOR = '#b98b5e';
export const DEFAULT_ROPE_ACCENT = '#7a5232';
export const DEFAULT_ROPE_WIDTH = 5;
export const MIN_ROPE_WIDTH = 1;
export const MAX_ROPE_WIDTH = 40;
export const NOTE_COLORS: readonly NoteColor[] = ['yellow', 'pink', 'blue', 'green', 'purple', 'gray'];
export const DEFAULT_CAMERA: BoardCamera = { x: 0, y: 0, zoom: 1 };

export type ParseResult =
  | { ok: true; board: Board; warnings: string[] }
  | { ok: false; error: string };

/** 空板：没有标题、没有便签、没有图钉，视角在原点 */
export function emptyBoard(): Board {
  return {
    version: FORMAT_VERSION,
    camera: { ...DEFAULT_CAMERA },
    title: '',
    description: '',
    notes: [],
    pins: [],
    ropes: [],
    ghostArrows: [],
    ghostTrees: [],
    ink: [],
    legend: { collapsed: false, items: [] },
    icons: {},
  };
}

/** 序列化回文件文本（保存时用）。空标题、空简介、空图钉、空绳子都不写进文件，保持干净。 */
export function serializeBoard(board: Board): string {
  const output: Record<string, unknown> = {
    version: board.version,
    camera: board.camera,
  };
  if (board.title) {
    output.title = board.title;
  }
  if (board.description) {
    output.description = board.description;
  }
  output.notes = board.notes.map((note) => {
    const item: Record<string, unknown> = {
      id: note.id,
      x: note.x,
      y: note.y,
      w: note.w,
      color: note.color,
      text: note.text,
    };
    // 普通文本便签不写 kind，只有表格便签才多一个字段
    if (note.tint) {
      item.tint = note.tint;
    }
    if (note.title) {
      item.title = note.title;
    }
    if (note.caption) {
      item.caption = note.caption;
    }
    if (note.image) {
      const image: Record<string, unknown> = {
        mime: note.image.mime,
        width: note.image.width,
        height: note.image.height,
        data: note.image.data,
      };
      if (note.image.full) {
        image.full = {
          width: note.image.full.width,
          height: note.image.full.height,
          data: note.image.full.data,
        };
      }
      item.image = image;
    }
    if (note.tags.length > 0) {
      item.tags = note.tags.map((tag) => ({
        id: tag.id,
        text: tag.text,
        color: tag.color,
        side: tag.side,
        ...(tag.kind === 'label' ? {} : { kind: tag.kind }),
      }));
    }
    if (note.kind !== 'text') {
      item.kind = note.kind;
    }
    if (note.codeLink) {
      item.codeLink = note.codeLink;
    }
    return item;
  });
  if (board.pins.length > 0) {
    output.pins = board.pins;
  }
  if (board.ink.length > 0) {
    output.ink = board.ink;
  }
  if (board.legend.items.length > 0 || board.legend.collapsed) {
    output.legend = board.legend;
  }
  if (board.ropes.length > 0) {
    // 绳头/绳尾是预留字段：没有实际形状（none）时不写进文件
    output.ropes = board.ropes.map((rope) => ({
      ...rope,
      ...(rope.head === 'none' ? { head: undefined } : {}),
      ...(rope.tail === 'none' ? { tail: undefined } : {}),
    }));
  }
  if (board.ghostArrows.length > 0) {
    output.ghostArrows = board.ghostArrows;
  }
  if (board.ghostTrees.length > 0) {
    output.ghostTrees = board.ghostTrees;
  }
  // 只有用户自定义图标才写进文件；内置图标不占体积
  if (Object.keys(board.icons).length > 0) {
    output.icons = board.icons;
  }
  return `${JSON.stringify(output, null, 2)}\n`;
}

/**
 * 把文件文本解析成 Board。
 * 空文件 = 空板；坏 JSON / 结构不对 = 返回错误（由界面展示，不抛异常）。
 */
export function parseBoard(text: string): ParseResult {
  const warnings: string[] = [];

  if (text.trim() === '') {
    return { ok: true, board: emptyBoard(), warnings };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `不是合法的 JSON：${(error as Error).message}` };
  }

  if (!isRecord(raw)) {
    return { ok: false, error: '文件顶层必须是一个 JSON 对象，例如 { "version": 1, "notes": [...] }' };
  }

  const version = toNumber(raw.version, FORMAT_VERSION);
  if (version > FORMAT_VERSION) {
    warnings.push(`文件版本 ${version} 高于当前支持的 ${FORMAT_VERSION}，部分内容可能不会被显示。`);
  }

  const camera = parseCamera(raw.camera, warnings);
  const title = typeof raw.title === 'string' ? raw.title : '';
  const description = typeof raw.description === 'string' ? raw.description : '';

  if (raw.notes !== undefined && !Array.isArray(raw.notes)) {
    return { ok: false, error: '"notes" 必须是数组' };
  }

  const notes: BoardNote[] = [];
  const rawNotes = Array.isArray(raw.notes) ? raw.notes : [];
  for (let index = 0; index < rawNotes.length; index++) {
    if (notes.length >= MAX_NOTES) {
      warnings.push(`便签数量超过上限 ${MAX_NOTES}，其余已忽略。`);
      break;
    }
    const parsed = parseNote(rawNotes[index], index, warnings);
    if (parsed) {
      notes.push(parsed);
    }
  }

  if (raw.pins !== undefined && !Array.isArray(raw.pins)) {
    return { ok: false, error: '"pins" 必须是数组' };
  }

  const pins: BoardPin[] = [];
  const rawPins = Array.isArray(raw.pins) ? raw.pins : [];
  for (let index = 0; index < rawPins.length; index++) {
    if (pins.length >= MAX_PINS) {
      warnings.push(`图钉数量超过上限 ${MAX_PINS}，其余已忽略。`);
      break;
    }
    const parsed = parsePin(rawPins[index], index, warnings);
    if (parsed) {
      pins.push(parsed);
    }
  }

  if (raw.ropes !== undefined && !Array.isArray(raw.ropes)) {
    return { ok: false, error: '"ropes" 必须是数组' };
  }

  const ropes: BoardRope[] = [];
  const rawRopes = Array.isArray(raw.ropes) ? raw.ropes : [];
  for (let index = 0; index < rawRopes.length; index++) {
    if (ropes.length >= MAX_ROPES) {
      warnings.push(`绳子数量超过上限 ${MAX_ROPES}，其余已忽略。`);
      break;
    }
    const parsed = parseRope(rawRopes[index], index, warnings);
    if (parsed) {
      ropes.push(parsed);
    }
  }

  const ink: BoardInkStroke[] = [];
  const rawInk = Array.isArray(raw.ink) ? raw.ink : [];

  if (raw.ghostArrows !== undefined && !Array.isArray(raw.ghostArrows)) {
    return { ok: false, error: '"ghostArrows" 必须是数组' };
  }
  const ghostArrows: BoardGhostArrow[] = [];
  const noteIds = new Set(notes.map((note) => note.id));
  const rawGhostArrows = Array.isArray(raw.ghostArrows) ? raw.ghostArrows : [];
  for (let index = 0; index < rawGhostArrows.length; index++) {
    if (ghostArrows.length >= MAX_GHOST_ARROWS) {
      warnings.push(`幽灵箭头数量超过上限 ${MAX_GHOST_ARROWS}，其余已忽略。`);
      break;
    }
    const parsed = parseGhostArrow(rawGhostArrows[index], index, noteIds, warnings);
    if (parsed) {
      ghostArrows.push(parsed);
    }
  }
  const ghostTrees = rebuildGhostTrees(ghostArrows, noteIds);
  for (let index = 0; index < rawInk.length; index++) {
    if (ink.length >= MAX_INK_STROKES) {
      warnings.push(`手绘笔画超过上限 ${MAX_INK_STROKES}，其余已忽略。`);
      break;
    }
    const parsed = parseInkStroke(rawInk[index], index, warnings);
    if (parsed) {
      ink.push(parsed);
    }
  }

  const legend = parseLegend(raw.legend, warnings);
  const icons = parseIcons(raw.icons, warnings);

  return {
    ok: true,
    board: { version, camera, title, description, notes, pins, ropes, ghostArrows, ghostTrees, ink, legend, icons },
    warnings,
  };
}

/** 文件内嵌的图标表：每个条目都过一遍白名单，坏掉的跳过并给警告 */
/** 图例最多条目数 */
export const MAX_LEGEND_ITEMS = 200;

/** 把选择集抽成图例样例：图片便签清空图片、多选时丢掉孤儿绳子、单条绳子允许单独成为条目 */
export function buildLegendSample(
  board: {
    notes: Array<Record<string, unknown>>;
    pins: Array<Record<string, unknown>>;
    ropes: Array<Record<string, unknown>>;
    ink: Array<Record<string, unknown>>;
  },
  ids: string[],
): LegendItem['sample'] | null {
  const wanted = new Set(ids);
  const notes = board.notes
    .filter((note) => typeof note.id === 'string' && wanted.has(note.id))
    .map((note) => {
      const next = { ...note };
      if (next.kind === 'photo') {
        // 图例里不带图片：变成同样的空图片框
        delete next.image;
      }
      return next;
    });
  const pins = board.pins.filter((pin) => typeof pin.id === 'string' && wanted.has(pin.id));
  const ink = board.ink
    .filter((stroke) => typeof stroke.id === 'string' && wanted.has(stroke.id))
    .map((stroke) => ({ ...stroke }));

  const noteIds = new Set(notes.map((note) => String(note.id)));
  const pinIds = new Set(pins.map((pin) => String(pin.id)));

  const singleRopeSelected = ids.length === 1 && board.ropes.some((rope) => rope.id === ids[0]);
  let ropes: Array<Record<string, unknown>> = [];

  if (singleRopeSelected) {
    // 单条绳子：端点不必在选中集里，换成占位端点，只保留样式
    const raw = board.ropes.find((rope) => rope.id === ids[0]);
    if (raw) {
      ropes = [{ ...raw, from: { kind: 'pin', id: '__legend__' }, to: { kind: 'pin', id: '__legend2__' } }];
    }
  } else {
    ropes = board.ropes
      .filter((rope) => typeof rope.id === 'string' && wanted.has(rope.id))
      .filter((rope) => {
        const fromAnchor = rope.from as { kind?: string; id?: string } | undefined;
        const toAnchor = rope.to as { kind?: string; id?: string } | undefined;
        if (!fromAnchor || !toAnchor) {
          return false;
        }
        const ok = (anchor: { kind?: string; id?: string }): boolean =>
          anchor.kind === 'note' ? noteIds.has(String(anchor.id)) : pinIds.has(String(anchor.id));
        return ok(fromAnchor) && ok(toAnchor);
      })
      .map((rope) => ({ ...rope }));
  }

  // 绑定的荧光笔：样例里没有那张便签就解绑成世界坐标（相对坐标无法单独解释）
  for (const stroke of ink) {
    const noteId = stroke.noteId;
    if (typeof noteId !== 'string' || noteIds.has(noteId)) {
      continue;
    }
    const source = board.notes.find((note) => note.id === noteId) as
      | { x?: unknown; y?: unknown }
      | undefined;
    const points = Array.isArray(stroke.points) ? (stroke.points as unknown[]) : [];
    if (source && typeof source.x === 'number' && typeof source.y === 'number') {
      const offsetX = source.x;
      const offsetY = source.y;
      stroke.points = points.map((value, index) =>
        Math.round(((typeof value === 'number' ? value : 0) + (index % 2 === 0 ? offsetX : offsetY)) * 10) / 10,
      );
    }
    delete stroke.noteId;
  }

  if (notes.length + pins.length + ropes.length + ink.length === 0) {
    return null;
  }

  return { notes, pins, ropes, ink };
}

function parseLegend(value: unknown, warnings: string[]): BoardLegend {
  const fallback: BoardLegend = { collapsed: false, items: [] };
  if (!value || typeof value !== 'object') {
    return fallback;
  }
  const record = value as { collapsed?: unknown; items?: unknown };
  const collapsed = record.collapsed === true;
  const rawItems = Array.isArray(record.items) ? record.items : [];
  const items: LegendItem[] = [];

  for (const raw of rawItems) {
    if (items.length >= MAX_LEGEND_ITEMS) {
      warnings.push(`图例条目超过上限 ${MAX_LEGEND_ITEMS}，其余已忽略。`);
      break;
    }
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const item = raw as { id?: unknown; name?: unknown; description?: unknown; sample?: unknown };
    if (typeof item.id !== 'string' || !item.id) {
      continue;
    }
    const sample =
      item.sample && typeof item.sample === 'object'
        ? (item.sample as Record<string, unknown>)
        : null;
    if (!sample) {
      continue;
    }
    const cleaned = {
      notes: Array.isArray(sample.notes) ? sample.notes.filter((n) => n && typeof n === 'object') : [],
      pins: Array.isArray(sample.pins) ? sample.pins.filter((p) => p && typeof p === 'object') : [],
      ropes: Array.isArray(sample.ropes) ? sample.ropes.filter((r) => r && typeof r === 'object') : [],
      ink: Array.isArray(sample.ink) ? sample.ink.filter((s) => s && typeof s === 'object') : [],
    };
    if (cleaned.notes.length + cleaned.pins.length + cleaned.ropes.length + cleaned.ink.length === 0) {
      continue;
    }
    items.push({
      id: item.id,
      name: typeof item.name === 'string' ? item.name.slice(0, 80) : '未命名',
      description: typeof item.description === 'string' ? item.description.slice(0, 200) : undefined,
      sample: cleaned as LegendItem['sample'],
    });
  }

  return { collapsed, items };
}

function parseIcons(value: unknown, warnings: string[]): Record<string, BoardIcon> {
  if (value === undefined) {
    return {};
  }
  if (!isRecord(value)) {
    warnings.push('"icons" 不是对象，已忽略。');
    return {};
  }

  const icons: Record<string, BoardIcon> = {};
  for (const [name, raw] of Object.entries(value)) {
    if (!ICON_NAME_PATTERN.test(name)) {
      warnings.push(`图标名 "${name}" 不合法（只能用小写字母），已忽略。`);
      continue;
    }
    const icon = sanitizeIcon(raw);
    if (icon) {
      icons[name] = icon;
    } else {
      warnings.push(`图标 "${name}" 的数据不完整，已忽略。`);
    }
  }

  return icons;
}

function parseCamera(value: unknown, warnings: string[]): BoardCamera {
  if (value === undefined) {
    return { ...DEFAULT_CAMERA };
  }
  if (!isRecord(value)) {
    warnings.push('"camera" 不是对象，已忽略。');
    return { ...DEFAULT_CAMERA };
  }

  const zoom = clamp(toNumber(value.zoom, DEFAULT_CAMERA.zoom), MIN_ZOOM, MAX_ZOOM);
  if (value.zoom !== undefined && zoom !== value.zoom) {
    warnings.push(`缩放倍率超出 ${MIN_ZOOM}–${MAX_ZOOM}，已夹紧到 ${zoom}。`);
  }

  return {
    x: toNumber(value.x, DEFAULT_CAMERA.x),
    y: toNumber(value.y, DEFAULT_CAMERA.y),
    zoom,
  };
}

function parseNote(value: unknown, index: number, warnings: string[]): BoardNote | undefined {
  if (!isRecord(value)) {
    warnings.push(`notes[${index}] 不是对象，已跳过。`);
    return undefined;
  }

  if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) {
    warnings.push(`notes[${index}] 缺少有效的 x/y 坐标，已跳过。`);
    return undefined;
  }

  const width = toNumber(value.w, DEFAULT_NOTE_WIDTH);
  const color = NOTE_COLORS.includes(value.color as NoteColor) ? (value.color as NoteColor) : 'yellow';
  const kind: NoteKind =
    value.kind === 'table'
      ? 'table'
      : value.kind === 'photo'
        ? 'photo'
        : value.kind === 'todo'
          ? 'todo'
          : value.kind === 'annotation'
            ? 'annotation'
            : value.kind === 'shader'
              ? 'shader'
              : 'text';

  const image = parseImage(value.image, warnings, index);
  return {
    id: typeof value.id === 'string' && value.id ? value.id : `note-${index + 1}`,
    x: value.x,
    y: value.y,
    w: width > 0 ? width : DEFAULT_NOTE_WIDTH,
    color,
    tint:
      typeof value.tint === 'string' && HEX_COLOR.test(value.tint) ? value.tint.toLowerCase() : '',
    text: typeof value.text === 'string' ? value.text : '',
    title: typeof value.title === 'string' ? value.title : '',
    caption: typeof value.caption === 'string' ? value.caption : '',
    ...(image ? { image } : {}),
    tags: parseTags(value.tags, index, warnings),
    kind,
    ...(() => {
      const codeLink = normalizeCodeLink(value.codeLink);
      return codeLink ? { codeLink } : {};
    })(),
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const DEFAULT_TAG_COLOR = '#d9d4c5';

/** 附属标签列表：坏条目跳过，数量超限截断 */
function parseTags(value: unknown, index: number, warnings: string[]): NoteTag[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    warnings.push(`notes[${index}] 的 tags 不是数组，已忽略。`);
    return [];
  }

  const tags: NoteTag[] = [];
  for (const raw of value) {
    if (tags.length >= MAX_NOTE_TAGS) {
      warnings.push(`notes[${index}] 的标签超过 ${MAX_NOTE_TAGS} 个，其余已忽略。`);
      break;
    }
    if (!isRecord(raw) || typeof raw.text !== 'string' || !raw.text.trim()) {
      continue;
    }

    const side = NOTE_TAG_SIDES.includes(raw.side as NoteTagSide)
      ? (raw.side as NoteTagSide)
      : 'right';

    tags.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `tag-${tags.length + 1}`,
      text: raw.text.trim().slice(0, 40),
      color: typeof raw.color === 'string' && HEX_COLOR.test(raw.color) ? raw.color : DEFAULT_TAG_COLOR,
      side,
      kind: 'label',
    });
  }

  return tags;
}

/** 图片字段：缺字段或形状不对就当作没有图片（不报错，让便签显示空状态） */
function parseImage(value: unknown, warnings: string[], index: number): BoardImage | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const width = toNumber(value.width, 0);
  const height = toNumber(value.height, 0);
  if (
    typeof value.data !== 'string' ||
    !value.data ||
    typeof value.mime !== 'string' ||
    width <= 0 ||
    height <= 0
  ) {
    warnings.push(`notes[${index}] 的图片数据不完整，已忽略这张图。`);
    return undefined;
  }

  const image: BoardImage = {
    mime: value.mime,
    width,
    height,
    data: value.data,
  };

  if (isRecord(value.full)) {
    const fullWidth = toNumber(value.full.width, 0);
    const fullHeight = toNumber(value.full.height, 0);
    if (typeof value.full.data === 'string' && value.full.data && fullWidth > 0 && fullHeight > 0) {
      image.full = {
        mime: typeof value.full.mime === 'string' && value.full.mime ? value.full.mime : value.mime,
        width: fullWidth,
        height: fullHeight,
        data: value.full.data,
      };
    }
  }

  // 显示倍数：0.5 ~ 3，缺省 1（和普通便签同宽）
  const scale = toNumber(value.scale, 1);
  image.scale = clamp(Math.round(scale * 10) / 10, PHOTO_SCALE_MIN, PHOTO_SCALE_MAX);

  return image;
}

/** 图片便签的显示倍数范围 */
export const PHOTO_SCALE_MIN = 0.5;
export const PHOTO_SCALE_MAX = 3;
/** 一倍数对应的宽度：和普通便签同宽 */
export const PHOTO_BASE_WIDTH = DEFAULT_NOTE_WIDTH;

/** 纯文本便签的最小字段集合，新建便签时用 */
export function createNote(input: {
  x: number;
  y: number;
  text: string;
  w?: number;
  color?: NoteColor;
  kind?: NoteKind;
  title?: string;
}): BoardNote {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `note-${Date.now().toString(36)}`,
    x: input.x,
    y: input.y,
    w: input.w ?? DEFAULT_NOTE_WIDTH,
    color: input.color ?? 'yellow',
    tint: '',
    text: input.text,
    title: input.title ?? '',
    caption: '',
    tags: [],
    kind: input.kind ?? 'text',
  };
}

function parsePin(value: unknown, index: number, warnings: string[]): BoardPin | undefined {
  if (!isRecord(value)) {
    warnings.push(`pins[${index}] 不是对象，已跳过。`);
    return undefined;
  }

  if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) {
    warnings.push(`pins[${index}] 缺少有效的 x/y 坐标，已跳过。`);
    return undefined;
  }

  return {
    id: typeof value.id === 'string' && value.id ? value.id : `pin-${index + 1}`,
    x: value.x,
    y: value.y,
  };
}

/** 新建裸图钉时用 */
export function createPin(input: { x: number; y: number }): BoardPin {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `pin-${Date.now().toString(36)}`,
    x: input.x,
    y: input.y,
  };
}

function toAnchor(value: unknown): RopeAnchor | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (value.kind !== 'pin' && value.kind !== 'note') {
    return undefined;
  }
  if (typeof value.id !== 'string' || value.id === '') {
    return undefined;
  }
  return { kind: value.kind, id: value.id };
}

/**
 * 往原始 JSON 里加一条绳子。
 *
 * 规则：**同一对图钉之间只保留一条**——新绳子会覆盖旧绳子（正反方向都算），
 * 所以反复从 A 拉向 B 不会越积越多。两端重合的退化绳子直接拒绝。
 *
 * 直接改传入的对象；结构不合法时返回 false（调用方据此决定要不要写回）。
 */
export function upsertRope(
  raw: unknown,
  input: {
    id?: unknown;
    from?: unknown;
    to?: unknown;
    style?: unknown;
    color?: unknown;
    accent?: unknown;
    width?: unknown;
    head?: unknown;
    tail?: unknown;
  },
): boolean {
  if (!isRecord(raw)) {
    return false;
  }

  const record = raw as Record<string, unknown>;
  if (record.ropes !== undefined && !Array.isArray(record.ropes)) {
    return false;
  }

  const id = input.id;
  if (typeof id !== 'string' || id === '') {
    return false;
  }

  const from = toAnchor(input.from);
  const to = toAnchor(input.to);
  if (!from || !to) {
    return false;
  }
  // 两端是同一个图钉：没有意义
  if (from.kind === to.kind && from.id === to.id) {
    return false;
  }

  const sameAnchor = (candidate: unknown, anchor: RopeAnchor): boolean => {
    if (!isRecord(candidate)) {
      return false;
    }
    return candidate.kind === anchor.kind && candidate.id === anchor.id;
  };

  const list = Array.isArray(record.ropes) ? (record.ropes as Array<Record<string, unknown>>) : [];
  const kept = list.filter((item) => {
    if (!isRecord(item)) {
      return true;
    }
    const existingFrom = item.from;
    const existingTo = item.to;
    const samePair =
      (sameAnchor(existingFrom, from) && sameAnchor(existingTo, to)) ||
      (sameAnchor(existingFrom, to) && sameAnchor(existingTo, from));
    return !samePair;
  });

  kept.push({
    id,
    from,
    to,
    style: typeof input.style === 'string' ? input.style : DEFAULT_ROPE_STYLE,
    color: typeof input.color === 'string' ? input.color : DEFAULT_ROPE_COLOR,
    accent: typeof input.accent === 'string' ? input.accent : DEFAULT_ROPE_ACCENT,
    width: typeof input.width === 'number' ? input.width : DEFAULT_ROPE_WIDTH,
    head: ROPE_ENDS.includes(input.head as RopeEnd) ? (input.head as RopeEnd) : 'none',
    tail: ROPE_ENDS.includes(input.tail as RopeEnd) ? (input.tail as RopeEnd) : 'none',
  });

  record.ropes = kept;
  return true;
}

/** 手绘笔画的默认颜色与上限 */
export const DEFAULT_INK_COLOR = '#2b2b2b';
export const MAX_INK_STROKES = 5000;
export const MAX_INK_POINTS = 20000;
const INK_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

/** 单条笔画的校验（也供扩展侧新增笔画时复用） */
export function normalizeInkStroke(value: unknown): BoardInkStroke | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const rawPoints = value.points;
  if (!Array.isArray(rawPoints) || rawPoints.length < 4 || rawPoints.length % 2 !== 0) {
    return undefined;
  }

  const points: number[] = [];
  for (const item of rawPoints) {
    if (!isFiniteNumber(item)) {
      return undefined;
    }
    points.push(Math.round(item * 10) / 10);
    if (points.length >= MAX_INK_POINTS * 2) {
      break;
    }
  }

  const tool: InkTool = INK_TOOLS.includes(value.tool as InkTool)
    ? (value.tool as InkTool)
    : 'pen';
  const width = clamp(toNumber(value.width, 3), 1, 40);
  const rawOpacity = toNumber(value.opacity, tool === 'highlighter' ? 0.35 : 1);
  const opacity = Math.round(clamp(rawOpacity, 0.05, 1) * 100) / 100;
  const color =
    typeof value.color === 'string' && INK_COLOR_PATTERN.test(value.color)
      ? value.color.toLowerCase()
      : DEFAULT_INK_COLOR;

  const stroke: BoardInkStroke = {
    id: typeof value.id === 'string' && value.id ? value.id : `ink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    tool,
    color,
    width,
    opacity,
    points,
  };

  // 只有荧光笔能绑定便签
  if (tool === 'highlighter' && typeof value.noteId === 'string' && value.noteId) {
    stroke.noteId = value.noteId;
  }

  return stroke;
}

function parseInkStroke(
  value: unknown,
  index: number,
  warnings: string[],
): BoardInkStroke | undefined {
  const stroke = normalizeInkStroke(value);
  if (!stroke) {
    warnings.push(`ink[${index}] 不是有效的笔画，已跳过。`);
    return undefined;
  }
  if (typeof (value as { id?: unknown }).id !== 'string') {
    stroke.id = `ink-${index + 1}`;
  }
  return stroke;
}

function parseRope(value: unknown, index: number, warnings: string[]): BoardRope | undefined {
  if (!isRecord(value)) {
    warnings.push(`ropes[${index}] 不是对象，已跳过。`);
    return undefined;
  }

  const from = toAnchor(value.from);
  const to = toAnchor(value.to);
  if (!from || !to) {
    warnings.push(`ropes[${index}] 的 from/to 必须是 { kind: "pin"|"note", id }，已跳过。`);
    return undefined;
  }

  const style = ROPE_STYLES.includes(value.style as RopeStyle)
    ? (value.style as RopeStyle)
    : DEFAULT_ROPE_STYLE;

  const width = clamp(
    toNumber(value.width, DEFAULT_ROPE_WIDTH),
    MIN_ROPE_WIDTH,
    MAX_ROPE_WIDTH,
  );

  return {
    id: typeof value.id === 'string' && value.id ? value.id : `rope-${index + 1}`,
    from,
    to,
    style,
    color: typeof value.color === 'string' && value.color ? value.color : DEFAULT_ROPE_COLOR,
    head: ROPE_ENDS.includes(value.head as RopeEnd) ? (value.head as RopeEnd) : 'none',
    tail: ROPE_ENDS.includes(value.tail as RopeEnd) ? (value.tail as RopeEnd) : 'none',
    accent: typeof value.accent === 'string' && value.accent ? value.accent : DEFAULT_ROPE_ACCENT,
    width,
  };
}

function parseGhostArrow(
  value: unknown,
  index: number,
  noteIds: Set<string>,
  warnings: string[],
): BoardGhostArrow | undefined {
  if (!isRecord(value)) {
    warnings.push(`ghostArrows[${index}] 不是对象，已跳过。`);
    return undefined;
  }
  const from = typeof value.from === 'string' ? value.from : '';
  const to = typeof value.to === 'string' ? value.to : '';
  if (!from || !to || from === to || !noteIds.has(from) || !noteIds.has(to)) {
    warnings.push(`ghostArrows[${index}] 的 from/to 必须指向两张不同的便签，已跳过。`);
    return undefined;
  }
  const shape: GhostArrowShape = value.shape === 'polyline' ? 'polyline' : 'straight';
  return {
    id: typeof value.id === 'string' && value.id ? value.id : `ghost-arrow-${index + 1}`,
    from,
    to,
    shape,
  };
}

/**
 * 从幽灵箭头重新计算生成森林。
 * 方向是 from → to（生成方向），和视觉箭头指向无关。
 */
export function rebuildGhostTrees(
  arrows: BoardGhostArrow[],
  noteIds: Set<string>,
): BoardGhostTree[] {
  const valid = arrows.filter((arrow) => noteIds.has(arrow.from) && noteIds.has(arrow.to));
  if (valid.length === 0) {
    return [];
  }

  const outgoing = new Map<string, BoardGhostArrow[]>();
  const hasIncoming = new Set<string>();
  const nodeOrder: string[] = [];
  const seenNodes = new Set<string>();
  const addNode = (id: string): void => {
    if (!seenNodes.has(id)) {
      seenNodes.add(id);
      nodeOrder.push(id);
    }
  };

  for (const arrow of valid) {
    addNode(arrow.from);
    addNode(arrow.to);
    hasIncoming.add(arrow.to);
    const list = outgoing.get(arrow.from);
    if (list) {
      list.push(arrow);
    } else {
      outgoing.set(arrow.from, [arrow]);
    }
  }

  const visitedNodes = new Set<string>();
  const usedArrows = new Set<string>();
  const trees: BoardGhostTree[] = [];

  const walk = (root: string): void => {
    if (visitedNodes.has(root)) {
      return;
    }
    const arrowsInTree: string[] = [];
    const stack = [root];
    visitedNodes.add(root);
    while (stack.length > 0) {
      const node = stack.pop() as string;
      for (const arrow of outgoing.get(node) ?? []) {
        if (usedArrows.has(arrow.id)) {
          continue;
        }
        usedArrows.add(arrow.id);
        arrowsInTree.push(arrow.id);
        if (!visitedNodes.has(arrow.to)) {
          visitedNodes.add(arrow.to);
          stack.push(arrow.to);
        }
      }
    }
    if (arrowsInTree.length > 0) {
      trees.push({ root, arrows: arrowsInTree });
    }
  };

  for (const node of nodeOrder) {
    if (!hasIncoming.has(node)) {
      walk(node);
    }
  }
  // 环或异常数据：把剩余箭头各自挂成树，避免箭头从森林里消失
  for (const arrow of valid) {
    if (!usedArrows.has(arrow.id)) {
      walk(arrow.from);
    }
  }

  return trees;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function toNumber(value: unknown, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 剪贴板里的一份板内容（原始对象，粘贴时重编号） */
export interface ClipboardPayload {
  notes: Array<Record<string, unknown>>;
  pins: Array<Record<string, unknown>>;
  ropes: Array<Record<string, unknown>>;
  ink: Array<Record<string, unknown>>;
}

/**
 * 把一份复制内容展开成可以插入目标板的对象：
 * 重新生成 id、按落点偏移、重连绳子两端、丢弃连不上新对象的绳子。
 *
 * 纯函数：不读写文件；id 由调用方给（测试里可传确定性实现）。
 */
export function expandClipboardPayload(
  clip: ClipboardPayload,
  at: { x: number; y: number } | null,
  makeId: () => string,
): ClipboardPayload {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const note of clip.notes) {
    xs.push(typeof note.x === 'number' ? note.x : 0);
    ys.push(typeof note.y === 'number' ? note.y : 0);
  }
  for (const pin of clip.pins) {
    xs.push(typeof pin.x === 'number' ? pin.x : 0);
    ys.push(typeof pin.y === 'number' ? pin.y : 0);
  }
  // 只复制笔迹时，直接用笔迹的包围盒做基准，否则粘出来会按笔迹自身的坐标跑偏
  for (const stroke of Array.isArray(clip.ink) ? clip.ink : []) {
    const points = Array.isArray(stroke.points) ? stroke.points : [];
    for (let index = 0; index + 1 < points.length; index += 2) {
      const x = points[index];
      const y = points[index + 1];
      if (typeof x === 'number' && typeof y === 'number') {
        xs.push(x);
        ys.push(y);
      }
    }
  }

  const minX = xs.length ? Math.min(...xs) : 0;
  const minY = ys.length ? Math.min(...ys) : 0;
  const target = at ?? { x: minX + 24, y: minY + 24 };
  const dx = target.x - minX;
  const dy = target.y - minY;

  const noteIds = new Map<string, string>();
  const pinIds = new Map<string, string>();

  const notes = clip.notes.map((note) => {
    const id = makeId();
    if (typeof note.id === 'string') {
      noteIds.set(note.id, id);
    }
    const tags = Array.isArray(note.tags)
      ? note.tags
          .filter((tag): tag is Record<string, unknown> => Boolean(tag) && typeof tag === 'object')
          .map((tag) => ({ ...tag, id: makeId() }))
      : [];
    return {
      ...note,
      id,
      x: Math.round(((typeof note.x === 'number' ? note.x : 0) + dx) * 10) / 10,
      y: Math.round(((typeof note.y === 'number' ? note.y : 0) + dy) * 10) / 10,
      tags,
    };
  });

  const pins = clip.pins.map((pin) => {
    const id = makeId();
    if (typeof pin.id === 'string') {
      pinIds.set(pin.id, id);
    }
    return {
      ...pin,
      id,
      x: Math.round(((typeof pin.x === 'number' ? pin.x : 0) + dx) * 10) / 10,
      y: Math.round(((typeof pin.y === 'number' ? pin.y : 0) + dy) * 10) / 10,
    };
  });

  const remap = (anchor: unknown): Record<string, unknown> | null => {
    if (!anchor || typeof anchor !== 'object') {
      return null;
    }
    const value = anchor as { kind?: unknown; id?: unknown };
    if (typeof value.id !== 'string') {
      return null;
    }
    if (value.kind === 'note') {
      const next = noteIds.get(value.id);
      return next ? { kind: 'note', id: next } : null;
    }
    if (value.kind === 'pin') {
      const next = pinIds.get(value.id);
      return next ? { kind: 'pin', id: next } : null;
    }
    return null;
  };

  const ropes: Array<Record<string, unknown>> = [];
  for (const rope of clip.ropes) {
    const from = remap(rope.from);
    const to = remap(rope.to);
    if (!from || !to) {
      continue;
    }
    ropes.push({ ...rope, id: makeId(), from, to });
  }

  const ink = (Array.isArray(clip.ink) ? clip.ink : []).map((stroke) => {
    const points = Array.isArray(stroke.points) ? stroke.points : [];
    const shifted = points.map((value, index) =>
      Math.round(((typeof value === 'number' ? value : 0) + (index % 2 === 0 ? dx : dy)) * 10) / 10,
    );
    const next: Record<string, unknown> = {
      ...stroke,
      id: makeId(),
      points: shifted,
    };
    // 粘出来的荧光笔不再绑定原便签（目标板上的便签 id 已经换过）
    delete next.noteId;
    return next;
  });

  return { notes, pins, ropes, ink };
}

/** 把绑在便签上的荧光笔转成世界坐标（脱离绑定）；坐标本来就相对的才需要 */
export function unbindInkStroke(
  stroke: BoardInkStroke,
  note: { x: number; y: number } | null,
): BoardInkStroke {
  if (!stroke.noteId || !note) {
    return stroke;
  }
  const points = stroke.points.map((value, index) =>
    Math.round((value + (index % 2 === 0 ? note.x : note.y)) * 10) / 10,
  );
  const next: BoardInkStroke = { ...stroke, points };
  delete next.noteId;
  return next;
}

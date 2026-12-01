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

export interface BoardNote {
  /** 稳定唯一 id，后续做交互/连线时依赖它 */
  id: string;
  /** 便签左上角的世界坐标 */
  x: number;
  y: number;
  /** 宽度（像素/世界单位）；高度由内容自动撑开 */
  w: number;
  color: NoteColor;
  text: string;
}

export interface BoardPin {
  /** 稳定唯一 id：以后「绳子」要靠它找到附着点 */
  id: string;
  /** 钉入点的世界坐标（就是针尖扎在纸上的那个点） */
  x: number;
  y: number;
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
}

export const FORMAT_VERSION = 1;
export const DEFAULT_NOTE_WIDTH = 220;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
/** 防御性上限：避免一个坏文件把编辑器卡死 */
export const MAX_NOTES = 2000;
export const MAX_PINS = 2000;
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
  };
}

/** 序列化回文件文本（保存时用）。空标题、空简介、空图钉都不写进文件，保持干净。 */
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
  output.notes = board.notes;
  if (board.pins.length > 0) {
    output.pins = board.pins;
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

  return { ok: true, board: { version, camera, title, description, notes, pins }, warnings };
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

  return {
    id: typeof value.id === 'string' && value.id ? value.id : `note-${index + 1}`,
    x: value.x,
    y: value.y,
    w: width > 0 ? width : DEFAULT_NOTE_WIDTH,
    color,
    text: typeof value.text === 'string' ? value.text : '',
  };
}

/** 纯文本便签的最小字段集合，新建便签时用 */
export function createNote(input: {
  x: number;
  y: number;
  text: string;
  w?: number;
  color?: NoteColor;
}): BoardNote {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `note-${Date.now().toString(36)}`,
    x: input.x,
    y: input.y,
    w: input.w ?? DEFAULT_NOTE_WIDTH,
    color: input.color ?? 'yellow',
    text: input.text,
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

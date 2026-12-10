import type { CodeLocation } from './code/features';
import type { NoteCodeLink, NoteColor, NoteKind } from './format';

export type { CodeLocation } from './code/features';

/**
 * TS ↔ webview 的“代码位置 → 便签”通信层。
 *
 * 功能实现统一返回 CodeLocation[]；这里把位置变成便签 JSON。
 * 便签位置（x/y）是可选的：不填时由后续“便签位置决策”统一控制。
 */

export interface LocationNoteJson {
  /** 便签正文；不填时使用符号名 */
  text: string;
  /** 便签指向的代码位置 */
  codeLink: NoteCodeLink;
  kind?: NoteKind;
  color?: NoteColor;
  tint?: string;
  title?: string;
  /** 位置决策层可填；不填则由 webview 放置策略决定 */
  x?: number;
  y?: number;
}

export interface CreateLocationNotesMessage {
  type: 'createLocationNotes';
  notes: LocationNoteJson[];
}

export const LOCATION_NOTES_MESSAGE = 'createLocationNotes' as const;

export interface LocationNoteOptions {
  /** 对应源码行文本，用于便签正文；没有就用符号名 */
  lineText?: string;
  kind?: NoteKind;
  color?: NoteColor;
  tint?: string;
  title?: string;
}

/** 把一条代码位置变成便签 JSON（不含 id/w，放置层负责） */
export function locationToNoteJson(
  location: CodeLocation,
  options: LocationNoteOptions = {},
): LocationNoteJson {
  const line = Math.max(1, Math.floor(location.line));
  const column = Math.max(1, Math.floor(location.column));
  const codeLink: NoteCodeLink = {
    path: location.path.replace(/\\/g, '/'),
    line,
    column,
    language: location.language ?? '',
    symbol: location.symbol ?? '',
    symbols: [],
  };

  return {
    text: options.lineText?.trim() || location.symbol || '',
    codeLink,
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.color ? { color: options.color } : {}),
    ...(options.tint ? { tint: options.tint } : {}),
    ...(options.title ? { title: options.title } : {}),
  };
}

export function buildLocationNotes(
  locations: CodeLocation[],
  options: LocationNoteOptions = {},
): LocationNoteJson[] {
  return locations.map((location) => locationToNoteJson(location, options));
}

export function createLocationNotesMessage(
  locations: CodeLocation[],
  options: LocationNoteOptions = {},
): CreateLocationNotesMessage {
  return {
    type: LOCATION_NOTES_MESSAGE,
    notes: buildLocationNotes(locations, options),
  };
}

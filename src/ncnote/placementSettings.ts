import * as vscode from 'vscode';
import { NOTE_DIRECTIONS, type NoteDirection } from './placement';

export interface NotePlacementSettings {
  /** 过程方向：下一步骤往哪边生成 */
  processDirection: NoteDirection;
  /** 继承方向：后续继承关系往哪边生成（暂时只注册） */
  inheritanceDirection: NoteDirection;
  /** 两张便签的边缘间距 */
  spacing: number;
}

const SECTION = 'nickelCodeNotes.notes';
const DEFAULT_SPACING = 40;

export function readNotePlacement(): NotePlacementSettings {
  const config = vscode.workspace.getConfiguration(SECTION);
  const processRaw = config.get<string>('processDirection');
  const inheritanceRaw = config.get<string>('inheritanceDirection');
  const spacingRaw = config.get<number>('spacing');
  return {
    processDirection: NOTE_DIRECTIONS.includes(processRaw as NoteDirection)
      ? (processRaw as NoteDirection)
      : 'leftToRight',
    inheritanceDirection: NOTE_DIRECTIONS.includes(inheritanceRaw as NoteDirection)
      ? (inheritanceRaw as NoteDirection)
      : 'topToBottom',
    spacing:
      typeof spacingRaw === 'number' && Number.isFinite(spacingRaw)
        ? Math.max(0, Math.min(400, spacingRaw))
        : DEFAULT_SPACING,
  };
}

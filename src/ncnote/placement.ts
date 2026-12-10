export type NoteDirection = 'leftToRight' | 'rightToLeft' | 'topToBottom' | 'bottomToTop';

export const NOTE_DIRECTIONS: NoteDirection[] = [
  'leftToRight',
  'rightToLeft',
  'topToBottom',
  'bottomToTop',
];

export interface RectLike {
  x: number;
  y: number;
  w: number;
  h?: number;
}

export interface SizeLike {
  w: number;
  h?: number;
}

/** 根据方向把一张新便签放到锚点便签的正方向 */
export function placeRelative(
  anchor: RectLike,
  size: SizeLike,
  direction: NoteDirection,
  spacing: number,
): { x: number; y: number } {
  const gap = Math.max(0, spacing);
  if (direction === 'rightToLeft') {
    return { x: anchor.x - size.w - gap, y: anchor.y };
  }
  if (direction === 'topToBottom') {
    return { x: anchor.x, y: anchor.y + (anchor.h ?? 0) + gap };
  }
  if (direction === 'bottomToTop') {
    return { x: anchor.x, y: anchor.y - (size.h ?? 0) - gap };
  }
  return { x: anchor.x + anchor.w + gap, y: anchor.y };
}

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

export interface PlacementNote {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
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

function overlapsRange(start: number, length: number, otherStart: number, otherLength: number): boolean {
  return start < otherStart + otherLength && otherStart < start + length;
}

/**
 * 带避让的位置策略：
 * - 向右：优先向下避让；若右侧占位便签的父便签比自己的父便签更靠下，则改向上避让。
 * - 向下：优先向右避让。
 * 只按候选整列/整行的已有便签取最外沿，不填“空穴”。
 */
export function placeAvoiding(
  anchor: PlacementNote,
  size: { w: number; h: number },
  direction: NoteDirection,
  spacing: number,
  notes: PlacementNote[],
  parentOf: ReadonlyMap<string, string>,
): { x: number; y: number } {
  const gap = Math.max(0, spacing);
  const others = notes.filter((note) => note.id !== anchor.id);

  if (direction === 'leftToRight') {
    const x = anchor.x + anchor.w + gap;
    const column = others.filter((note) =>
      overlapsRange(x, size.w, note.x, note.w),
    );
    if (column.length === 0) {
      return { x, y: anchor.y };
    }

    const rowBlocker = column
      .filter((note) => overlapsRange(anchor.y, size.h, note.y, note.h))
      .sort(
        (a, b) =>
          a.x - b.x ||
          Math.abs(a.y + a.h / 2 - (anchor.y + size.h / 2)) -
            Math.abs(b.y + b.h / 2 - (anchor.y + size.h / 2)),
      )[0];
    // 正右侧这个空位本身没被占：不避让
    if (!rowBlocker) {
      return { x, y: anchor.y };
    }

    const blockerParent = parentOf.get(rowBlocker.id);
    // 右侧 blocker 是当前便签自己生成的子便签：父就是自己，直接向下
    if (blockerParent === anchor.id) {
      const bottom = Math.max(...column.map((note) => note.y + note.h));
      return { x, y: bottom + gap };
    }

    const ownParent = parentOf.get(anchor.id);
    const ownParentRect = ownParent ? notes.find((note) => note.id === ownParent) : undefined;
    const blockerParentRect = blockerParent
      ? notes.find((note) => note.id === blockerParent)
      : undefined;
    // 用中心比较“谁在下方”，避免高便签顶部更低但整体反而更靠上时误判
    const avoidUp = Boolean(
      ownParentRect &&
        blockerParentRect &&
        blockerParent !== ownParent &&
        blockerParentRect.y + blockerParentRect.h / 2 >
          ownParentRect.y + ownParentRect.h / 2,
    );

    if (avoidUp) {
      const top = Math.min(...column.map((note) => note.y));
      return { x, y: top - gap - size.h };
    }
    const bottom = Math.max(...column.map((note) => note.y + note.h));
    return { x, y: bottom + gap };
  }

  if (direction === 'topToBottom') {
    const y = anchor.y + anchor.h + gap;
    const row = others.filter((note) =>
      overlapsRange(y, size.h, note.y, note.h),
    );
    const slot = row.filter((note) =>
      overlapsRange(anchor.x, size.w, note.x, note.w),
    );
    // 正下方这个空位本身没被占：不避让
    if (slot.length === 0) {
      return { x: anchor.x, y };
    }
    const right = Math.max(...row.map((note) => note.x + note.w));
    return { x: right + gap, y };
  }

  return placeRelative(anchor, size, direction, spacing);
}


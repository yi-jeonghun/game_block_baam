import { bounds, type Piece, type Point } from './engine';

export type GridGeometry = { x: number; y: number; cell: number; size: number };

// Touch moves use logical canvas coordinates so sensitivity is the same at
// every screen size. Adjust these values independently after play-testing.
export const TOUCH_DRAG = {
  xGain: 1.15,
  yGain: 1.75,
  lift: 52,
  threshold: 5,
  minUpward: 8,
} as const;

export function snapAnchor(piece: Piece, center: Point, grid: GridGeometry): Point {
  const { w, h } = bounds(piece);
  return {
    x: Math.round((center.x - grid.x) / grid.cell - w / 2),
    y: Math.round((center.y - grid.y) / grid.cell - h / 2),
  };
}

export function touchDragAnchor(piece: Piece, start: Point, current: Point, grid: GridGeometry): Point | null {
  // Require a little upward intent: a tap or a swipe along the tray should
  // never unexpectedly place a block on the bottom row.
  if (start.y - current.y < TOUCH_DRAG.minUpward) return null;

  const center = {
    x: start.x + (current.x - start.x) * TOUCH_DRAG.xGain,
    y: start.y + (current.y - start.y) * TOUCH_DRAG.yGain - TOUCH_DRAG.lift,
  };

  // Do not snap to the board while the virtual piece is still below it.
  if (center.y > grid.y + grid.cell * grid.size) return null;

  const anchor = snapAnchor(piece, center, grid);
  const { w, h } = bounds(piece);
  // The faster movement must not send pieces off the top or side edges.
  return {
    x: Math.max(0, Math.min(grid.size - w, anchor.x)),
    y: Math.max(0, Math.min(grid.size - h, anchor.y)),
  };
}

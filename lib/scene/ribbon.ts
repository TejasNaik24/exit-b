import type { XY } from "../floor/types";

// A flat band along a line, for the graphics chip. It knows how far you have walked at every point,
// so drawing the line on, pulling it back and lighting up a part of it are each just a number.

/** `seen` are the same points where Gemini saw them. Without it, they don't move. */
export type Strip = { points: XY[]; seen?: XY[]; walked: number[] };

/** Two corners for every point, one on each side of the line. */
export type Ribbon = {
  tidy: Float32Array;
  tidySide: Float32Array;
  seen: Float32Array;
  seenSide: Float32Array;
  walked: Float32Array;
  /** -1 on the left, 1 on the right. */
  edge: Float32Array;
  /** Which strip it belongs to. */
  strip: Float32Array;
  index: Uint32Array;
};

const LONGEST_CORNER = 2; // At a sharp corner, its tip sticks out this much at most.

export function ribbon(strips: Strip[]): Ribbon {
  const count = strips.reduce((sum, { points }) => sum + points.length, 0);
  const pieces = strips.reduce((sum, { points }) => sum + Math.max(0, points.length - 1), 0);
  const pairs = () => new Float32Array(count * 4);
  const all: Ribbon = {
    tidy: pairs(), tidySide: pairs(), seen: pairs(), seenSide: pairs(),
    walked: new Float32Array(count * 2), edge: new Float32Array(count * 2), strip: new Float32Array(count * 2),
    index: new Uint32Array(pieces * 6),
  };
  let corner = 0;
  let next = 0;
  for (const [strip, { points, seen = points, walked }] of strips.entries()) {
    const sides = { tidy: sidesOf(points), seen: sidesOf(seen) };
    points.forEach((point, i) => {
      if (i > 0) {
        all.index.set([corner - 2, corner - 1, corner, corner, corner - 1, corner + 1], next);
        next += 6;
      }
      for (const edge of [-1, 1]) {
        all.tidy.set([point.x, point.y], corner * 2);
        all.seen.set([seen[i].x, seen[i].y], corner * 2);
        all.tidySide.set([sides.tidy[i].x, sides.tidy[i].y], corner * 2);
        all.seenSide.set([sides.seen[i].x, sides.seen[i].y], corner * 2);
        all.walked[corner] = walked[i];
        all.edge[corner] = edge;
        all.strip[corner] = strip;
        corner++;
      }
    });
  }
  return all;
}

/** Where the right edge of a band with half the width 1 is, seen from each point. */
function sidesOf(points: XY[]): XY[] {
  // What's on the right of each piece. A piece without length takes it from its neighbor.
  const rights: (XY | null)[] = points.slice(1).map((q, i) => {
    const [x, y] = [q.x - points[i].x, q.y - points[i].y];
    const length = Math.hypot(x, y);
    return length < 1e-6 ? null : { x: -y / length, y: x / length };
  });
  const before = (i: number) => rights.slice(0, i).findLast((right) => right !== null);
  const after = (i: number) => rights.slice(i).find((right) => right !== null);
  return points.map((_, i) => {
    const p = before(i) ?? after(i) ?? { x: 0, y: 1 };
    const q = after(i) ?? p;
    const sharp = 1 + p.x * q.x + p.y * q.y;
    const sum = { x: p.x + q.x, y: p.y + q.y };
    if (Math.hypot(sum.x, sum.y) >= LONGEST_CORNER * sharp) return p;
    return { x: sum.x / sharp, y: sum.y / sharp };
  });
}

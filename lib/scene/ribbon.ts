import type { XY } from "../floor/types";

// A flat band along a line, for the graphics chip. It knows how far you have walked at every point,
// so drawing the line on, pulling it back and lighting up a part of it are each just a number.

/** `seen` are the same points where Gemini saw them. Without it, they don't move. */
export type Strip = { points: XY[]; seen?: XY[]; walked: number[] };

/** Two corners for every point, one on each side of the line. Where it folds back there are four, so it doesn't twist. */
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
  const all = { tidy: [], tidySide: [], seen: [], seenSide: [], walked: [], edge: [], strip: [], index: [] } as Record<keyof Ribbon, number[]>;
  for (const [strip, { points, seen = points, walked }] of strips.entries()) {
    const sides = { tidy: sidesOf(points), seen: sidesOf(seen) };
    points.forEach((point, i) => {
      const corner = all.edge.length;
      if (i > 0) all.index.push(corner - 2, corner - 1, corner, corner, corner - 1, corner + 1);
      const [tidy, other] = [sides.tidy[i], sides.seen[i]];
      for (const which of tidy.length > 1 || other.length > 1 ? [0, 1] : [0]) {
        for (const edge of [-1, 1]) {
          const [tidySide, seenSide] = [tidy[which] ?? tidy[0], other[which] ?? other[0]];
          all.tidy.push(point.x, point.y);
          all.seen.push(seen[i].x, seen[i].y);
          all.tidySide.push(tidySide.x, tidySide.y);
          all.seenSide.push(seenSide.x, seenSide.y);
          all.walked.push(walked[i]);
          all.edge.push(edge);
          all.strip.push(strip);
        }
      }
    });
  }
  const { index, ...corners } = all;
  return { ...(Object.fromEntries(Object.entries(corners).map(([name, values]) => [name, new Float32Array(values)])) as Omit<Ribbon, "index">), index: new Uint32Array(index) };
}

/** Where the right edge of a band with half the width 1 is, seen from each point. Two answers where it folds back: for what comes before, and after. */
function sidesOf(points: XY[]): XY[][] {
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
    if (Math.hypot(sum.x, sum.y) >= LONGEST_CORNER * sharp) return [p, q];
    return [{ x: sum.x / sharp, y: sum.y / sharp }];
  });
}

import type { Wall, XY } from "./types";

// Small helpers for lines and boxes on the floor.

export const distance = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y);

export const mix = (p: XY, q: XY, share: number): XY => ({ x: p.x + (q.x - p.x) * share, y: p.y + (q.y - p.y) * share });

export function isInside(shape: XY[], { x, y }: XY): boolean {
  return shape.reduce((inside, p, i) => {
    const q = shape[(i + 1) % shape.length];
    return p.y > y !== q.y > y && x < p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x) ? !inside : inside;
  }, false);
}

/** Where `p` is for someone walking from `a` to `b`: how far along, and how far to their right. */
export function fromLine(p: XY, { a, b }: Wall): { along: number; right: number } {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return inBox(p, { at: a, angle });
}

/** A box on the floor. It reaches `from` to `to` along its angle, seen from `at`, and to both sides of it. */
export type Box = { at: XY; angle: number; from: number; to: number; left: number; right: number };

function inBox(p: XY, { at, angle }: Pick<Box, "at" | "angle">) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [x, y] = [p.x - at.x, p.y - at.y];
  return { along: x * cos + y * sin, right: y * cos - x * sin };
}

/** A box around a line. `longer` reaches past its two ends. */
export const boxAlong = ({ a, b }: Wall, side: number, longer = 0): Box => ({
  at: a,
  angle: Math.atan2(b.y - a.y, b.x - a.x),
  from: -longer,
  to: distance(a, b) + longer,
  left: side,
  right: side,
});

/** What is left of a wall without the part inside a box: no piece, one or two. */
export function cut(wall: Wall, box: Box): Wall[] {
  const [p, q] = [inBox(wall.a, box), inBox(wall.b, box)];
  let [enter, leave] = [0, 1];
  const limits: [number, number, number][] = [
    [p.along, q.along, box.from],
    [-p.along, -q.along, -box.to],
    [p.right, q.right, -box.left],
    [-p.right, -q.right, -box.right],
  ];
  for (const [start, end, limit] of limits) {
    if (start <= limit + TOUCHES && end <= limit + TOUCHES) return [wall];
    const crossing = (limit - start) / (end - start);
    if (start < limit) enter = Math.max(enter, crossing);
    else if (end < limit) leave = Math.min(leave, crossing);
  }
  if (enter >= leave) return [wall];
  const pieces: Wall[] = [];
  if (enter > 0) pieces.push({ a: wall.a, b: mix(wall.a, wall.b, enter) });
  if (leave < 1) pieces.push({ a: mix(wall.a, wall.b, leave), b: wall.b });
  return pieces;
}

const TOUCHES = 1e-6;

export type Hallway = Wall & { from: string; to: string };

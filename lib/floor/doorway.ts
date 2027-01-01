import { crossing } from "./doors";
import { distance, fromLine } from "./geometry";
import type { Wall, XY } from "./types";

// A map shows the door to a stairwell as a gap between two walls. Often only one of them stands across the way,
// and the other one runs right beside it.

// Floor units.
const WIDEST = 4; // Wider than this, it's where a hallway gets bigger, and not a door.
const NARROWEST = 0.8;
const BESIDE = -1; // Gemini's way can miss the gap by this much and run into the wall next to it.
const TOUCHES = 0.3; // Closer than this, two walls meet.
const IN_LINE = 0.6; // The two walls beside a door line up this well.
const ACROSS = Math.sin(Math.PI / 4);

export type Doorway = {
  /** How far along the way it is. */
  along: number;
  /** Where the gap begins and ends, from left to right for someone walking. */
  from: XY;
  to: XY;
};

/** Every gap between two walls that a straight way leads through, one after another. */
export function doorwaysOn(way: Wall, walls: Wall[]): Doorway[] {
  const direction = Math.atan2(way.b.y - way.a.y, way.b.x - way.a.x);
  const found = walls.flatMap((wall) => [[wall.a, wall.b], [wall.b, wall.a]].flatMap(([far, end]): Doorway[] => {
    const on = Math.atan2(end.y - far.y, end.x - far.x);
    if (Math.abs(Math.sin(on - direction)) < ACROSS) return [];
    // Where the wall would cross the way if it went on.
    const [cross] = crossing(end, on, way);
    if (cross === undefined || cross < BESIDE) return [];
    const ahead = (by: number): XY => ({ x: end.x + Math.cos(on) * by, y: end.y + Math.sin(on) * by });
    const others = walls.filter((other) => other !== wall).flatMap((other) => {
      const ends = [other.a, other.b].map((p) => fromLine(p, { a: end, b: ahead(1) }));
      return [...crossing(end, on, other), ...ends.filter(({ right }) => Math.abs(right) <= IN_LINE).map(({ along }) => along)];
    });
    const next = Math.min(...others.filter((along) => along > TOUCHES));
    if (next <= cross || next < NARROWEST || next > WIDEST) return [];
    const [from, to] = [end, ahead(next)].sort((p, q) => fromLine(p, way).right - fromLine(q, way).right);
    return [{ along: fromLine(ahead(cross), way).along, from, to }];
  }));
  // Both of its walls lead to the same gap.
  return found
    .sort((p, q) => p.along - q.along || distance(p.from, p.to) - distance(q.from, q.to))
    .filter(({ along }, i, all) => i === 0 || along - all[i - 1].along > IN_LINE);
}

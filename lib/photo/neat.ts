import type { Wall, XY } from "../floor/types";

// Walls read from a photo are never exact. They lean a little, stick out past each other, and the lines of small symbols
// look like walls too. In 3D that looks careless, so this draws the same building again with a ruler. It's only scenery:
// no route depends on a wall.

// Floor units.
const LEAN = Math.tan((5 * Math.PI) / 180); // Walls that lean less than this stand straight.
const SAME_LINE = 0.6;
const TOUCHING = 0.1;
const CLOSE = 0.6; // Two walls are a pair if this share of the shorter one runs beside the longer one.
const STICKS_OUT = 0.9; // So much of a wall is cut off behind the one it meets...
const OUT_OF_BUILDING = 2; // ...and even more if that's an outer wall.
const STOPS_SHORT = 0.9; // A wall that ends this close to another one goes on until it meets it. Doors are wider.
const AT_CORNER = 1;
const SHORTEST = 1.2;
const LOOSE = 4; // Shorter pieces that touch nothing are symbols or furniture.
const EDGE_TO_WALL = 1.2;

/** A level wall at a height `at`, or an upright one. */
type Line = { at: number; from: number; to: number };

/** The same walls: straight, in line, and meeting at their corners. `halfWidth` is half a hallway. */
export function neaten(walls: Wall[], halfWidth: number): Wall[] {
  const { level, upright, slanted } = sort(walls);
  const [rows, columns] = [level, upright].map((lines) => dropClose(lineUp(lines), halfWidth));
  const [metRows, metColumns] = [meet(rows, columns), meet(columns, rows)];
  return [
    ...dropLoose(metRows, metColumns).map(({ at, from, to }) => ({ a: { x: from, y: at }, b: { x: to, y: at } })),
    ...dropLoose(metColumns, metRows).map(({ at, from, to }) => ({ a: { x: at, y: from }, b: { x: at, y: to } })),
    ...slanted,
  ];
}

/** The building's edge, drawn along its outer walls. */
export function neatenOutline(outline: XY[], walls: Wall[]): XY[] {
  const { level, upright } = sort(walls);
  const edges = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const side = sort([{ a, b }]);
    const along = (own: Line, lines: Line[]) => {
      const near = lines.filter(({ at, from, to }) => Math.abs(at - own.at) <= EDGE_TO_WALL && Math.min(to, own.to) > Math.max(from, own.from));
      return near.sort((p, q) => Math.abs(p.at - own.at) - Math.abs(q.at - own.at))[0]?.at ?? own.at;
    };
    return { y: side.level[0] && along(side.level[0], level), x: side.upright[0] && along(side.upright[0], upright) };
  });
  const corners = outline.flatMap((corner, i): XY[] => {
    const [before, after] = [edges.at(i - 1)!, edges[i]];
    const first = { x: before.x ?? after.x ?? corner.x, y: before.y ?? after.y ?? corner.y };
    const second = { x: after.x ?? before.x ?? corner.x, y: after.y ?? before.y ?? corner.y };
    return first.x === second.x && first.y === second.y ? [first] : [first, second];
  });
  // Without corners in the middle of a straight edge.
  return corners.filter(({ x, y }, i) => {
    const [before, after] = [corners.at(i - 1)!, corners[(i + 1) % corners.length]];
    return (x - before.x) * (after.y - y) !== (y - before.y) * (after.x - x);
  });
}

function sort(walls: Wall[]) {
  const [level, upright, slanted]: [Line[], Line[], Wall[]] = [[], [], []];
  for (const wall of walls) {
    const { a, b } = wall;
    const [dx, dy] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
    if (dy <= LEAN * dx) level.push({ at: (a.y + b.y) / 2, from: Math.min(a.x, b.x), to: Math.max(a.x, b.x) });
    else if (dx <= LEAN * dy) upright.push({ at: (a.x + b.x) / 2, from: Math.min(a.y, b.y), to: Math.max(a.y, b.y) });
    else slanted.push(wall);
  }
  return { level, upright, slanted };
}

const lengthOf = ({ from, to }: Line) => to - from;

/** Walls that are almost in one line share it, and pieces that touch become one. Doors stay open. */
function lineUp(lines: Line[]): Line[] {
  const groups: Line[][] = [];
  for (const line of [...lines].sort((p, q) => p.at - q.at)) {
    const last = groups.at(-1);
    if (last && line.at - last[0].at <= SAME_LINE) last.push(line);
    else groups.push([line]);
  }
  return groups.flatMap((group) => {
    const at = group.reduce((sum, line) => sum + line.at * lengthOf(line), 0) / group.reduce((sum, line) => sum + lengthOf(line), 0);
    const pieces: Line[] = [];
    for (const { from, to } of group.sort((p, q) => p.from - q.from)) {
      const before = pieces.at(-1);
      if (before && from <= before.to + TOUCHING) before.to = Math.max(before.to, to);
      else pieces.push({ at, from, to });
    }
    return pieces;
  });
}

/** Nothing narrower than half a hallway is a room. Of two walls that close to each other, only the longer one stays. */
function dropClose(lines: Line[], halfWidth: number): Line[] {
  const kept: Line[] = [];
  for (const line of [...lines].sort((p, q) => lengthOf(q) - lengthOf(p))) {
    const isPair = kept.some(({ at, from, to }) => {
      return Math.abs(at - line.at) < halfWidth && Math.min(to, line.to) - Math.max(from, line.from) >= CLOSE * lengthOf(line);
    });
    if (!isPair) kept.push(line);
  }
  return kept;
}

/** Ends every wall exactly in the middle of the one it meets there. */
function meet(lines: Line[], others: Line[]): Line[] {
  return lines.flatMap((line) => {
    const crossing = others.filter(({ from, to }) => line.at >= from - AT_CORNER && line.at <= to + AT_CORNER).map(({ at }) => at);
    const endAt = (end: number, out: 1 | -1) => {
      const last = out * Math.max(...crossing.map((at) => at * out));
      return crossing
        .map((at) => ({ at, past: (end - at) * out }))
        .filter(({ at, past }) => past >= -STOPS_SHORT && past <= (at === last ? OUT_OF_BUILDING : STICKS_OUT))
        .sort((p, q) => Math.abs(p.past) - Math.abs(q.past))[0]?.at ?? end;
    };
    const met = { at: line.at, from: endAt(line.from, -1), to: endAt(line.to, 1) };
    return lengthOf(met) >= SHORTEST ? [met] : [];
  });
}

const dropLoose = (lines: Line[], others: Line[]) =>
  lines.filter((line) => lengthOf(line) >= LOOSE || others.some((other) => reaches(line, other.at) && reaches(other, line.at)));

const reaches = ({ from, to }: Line, at: number) => at >= from - TOUCHING && at <= to + TOUCHING;

import { boxAlong, cut, distance, fromLine, mix, type Box, type Hallway } from "./geometry";
import type { Wall, XY } from "./types";

// Floor units.
const READ_TWICE = 0.8; // Two hallways side by side, closer than this, are one that was read twice.
const SIDE_BY_SIDE = 2; // Hallways have to run next to each other for this long to share a wall.
const PARALLEL = Math.tan((12 * Math.PI) / 180);
const INTO_EACH_OTHER = 0.05; // Hallways overlap this much where they meet, so no wall stays between them.
const SAME_WALL = 0.35; // Two walls closer than this are one.
const ROOM = 2; // Two hallways with less than this between them have no room there, only a wall.
const SHORTEST = 0.3; // Shorter pieces are leftovers from cutting.

/**
 * Walls on both sides of every hallway. This works for every sign, even if its printed walls can't be used.
 * `closed` are the places where a hallway ends at a door or a stairwell. Everywhere else there is room to stand.
 */
export function wallsAlong(hallways: Hallway[], halfWidth: number, closed: ReadonlySet<string>): Wall[] {
  const boxes = hallways.map((hallway): Box => {
    const box = boxAlong(hallway, 0);
    const reach = (id: string) => reachPast(id, hallway, hallways, halfWidth, closed);
    return {
      ...box,
      from: -reach(hallway.from),
      to: box.to + reach(hallway.to),
      left: roomBeside(hallway, -1, hallways, halfWidth),
      right: roomBeside(hallway, 1, hallways, halfWidth),
    };
  });
  // The outline of all hallways together: every side, without the parts that are inside another hallway.
  const walls = boxes.flatMap((box) => {
    return boxes.reduce((pieces, other) => (other === box ? pieces : cutAll(pieces, [other])), sidesOf(box));
  });
  return join(walls);
}

export const cutAll = (walls: Wall[], boxes: Box[]): Wall[] =>
  boxes.reduce((pieces, box) => pieces.flatMap((wall) => cut(wall, box)), walls).filter(({ a, b }) => distance(a, b) >= SHORTEST);

/** How far a hallway goes past its end, so that the outer walls of a bend meet. */
function reachPast(id: string, hallway: Hallway, hallways: Hallway[], halfWidth: number, closed: ReadonlySet<string>) {
  const leaving = ({ from, a, b }: Hallway) => (from === id ? Math.atan2(b.y - a.y, b.x - a.x) : Math.atan2(a.y - b.y, a.x - b.x));
  const others = hallways.filter((other) => other !== hallway && (other.from === id || other.to === id));
  if (others.length === 0) return closed.has(id) ? 0 : halfWidth / 2;
  const circle = 2 * Math.PI;
  const turns = others.map((other) => (leaving(other) - leaving(hallway) + 2 * circle) % circle);
  const widestSide = Math.max(Math.min(...turns), circle - Math.max(...turns));
  const bend = widestSide - Math.PI;
  return Math.max(INTO_EACH_OTHER, bend > 0 ? Math.min(Math.tan(bend / 2), 1.5) * halfWidth : 0);
}

/** Half the hallway's width on one side. Less if another hallway runs right next to it, so a wall fits between them. */
function roomBeside(hallway: Hallway, side: -1 | 1, hallways: Hallway[], halfWidth: number) {
  const gaps = hallways.map((other) => side * (stretchBeside(other, hallway)?.right ?? 0)).filter((gap) => gap > READ_TWICE);
  return Math.min(halfWidth, ...gaps.map((gap) => gap / 2));
}

/** The part of a hallway that something else runs along, and how far that is to its right. */
function stretchBeside(other: Wall, hallway: Hallway): { start: number; end: number; right: number } | null {
  const [p, q] = [fromLine(other.a, hallway), fromLine(other.b, hallway)].sort((one, two) => one.along - two.along);
  const [start, end] = [Math.max(0, p.along), Math.min(distance(hallway.a, hallway.b), q.along)];
  if (end - start < SIDE_BY_SIDE || Math.abs(q.right - p.right) > PARALLEL * (q.along - p.along)) return null;
  return { start, end, right: p.right + ((q.right - p.right) * ((start + end) / 2 - p.along)) / (q.along - p.along) };
}

/**
 * What is missing between two hallways side by side. A way out and a way back always have a wall between them, but on a
 * sign it can be too faint to read. This goes on with the printed piece, or puts a wall in the middle.
 */
export function wallsBetween(hallways: Hallway[], walls: Wall[], halfWidth: number): Wall[] {
  return hallways.flatMap((hallway, i) => hallways.slice(i + 1).flatMap((other) => {
    const lane = stretchBeside(other, hallway);
    const gap = Math.abs(lane?.right ?? 0);
    if (!lane || gap <= READ_TWICE || gap >= 2 * halfWidth + ROOM) return [];

    const printed = walls.flatMap((wall) => {
      const part = stretchBeside(wall, hallway);
      const isBetween = part && part.right * lane.right > 0 && Math.abs(part.right) < gap;
      return isBetween && part.start < lane.end && part.end > lane.start ? [{ wall, right: part.right }] : [];
    });
    const right = printed.sort((p, q) => distance(q.wall.a, q.wall.b) - distance(p.wall.a, p.wall.b))[0]?.right ?? lane.right / 2;
    const angle = Math.atan2(hallway.b.y - hallway.a.y, hallway.b.x - hallway.a.x);
    const at = (along: number): XY => ({
      x: hallway.a.x + along * Math.cos(angle) - right * Math.sin(angle),
      y: hallway.a.y + along * Math.sin(angle) + right * Math.cos(angle),
    });
    return cutAll([{ a: at(lane.start), b: at(lane.end) }], [
      ...hallways.filter((one) => one !== hallway && one !== other).map((one) => boxAlong(one, halfWidth)),
      ...printed.map(({ wall }) => boxAlong(wall, SAME_WALL)),
    ]);
  }));
}

function sidesOf({ at, angle, from, to, left, right }: Box): Wall[] {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const corner = (along: number, across: number): XY => ({ x: at.x + along * cos - across * sin, y: at.y + along * sin + across * cos });
  const corners = [corner(from, -left), corner(to, -left), corner(to, right), corner(from, right)];
  return corners.map((a, i) => ({ a, b: corners[(i + 1) % 4] }));
}

/** Makes one wall out of pieces that lie on the same line. */
function join(walls: Wall[]): Wall[] {
  const joined = [...walls].sort((p, q) => distance(q.a, q.b) - distance(p.a, p.b));
  for (let i = 0; i < joined.length; i++) {
    for (let j = i + 1; j < joined.length; j++) {
      const both = together(joined[i], joined[j]);
      if (!both) continue;
      joined[i] = both;
      joined.splice(j, 1);
      j = i; // The longer wall may reach more pieces now.
    }
  }
  return joined;
}

function together(long: Wall, short: Wall): Wall | null {
  const length = distance(long.a, long.b);
  if (length === 0) return null;
  const ends = [fromLine(short.a, long), fromLine(short.b, long)];
  if (ends.some(({ right }) => Math.abs(right) > SAME_WALL)) return null;
  const [start, end] = [Math.min(ends[0].along, ends[1].along), Math.max(ends[0].along, ends[1].along)];
  if (start > length + INTO_EACH_OTHER || end < -INTO_EACH_OTHER) return null;
  const share = (end - start) / (end - start + length);
  const aside = ((ends[0].right + ends[1].right) / 2) * share;
  const [x, y] = [(long.b.x - long.a.x) / length, (long.b.y - long.a.y) / length];
  const moved = ({ x: px, y: py }: XY): XY => ({ x: px - y * aside, y: py + x * aside });
  const [from, to] = [Math.min(0, start), Math.max(length, end)];
  return { a: moved(mix(long.a, long.b, from / length)), b: moved(mix(long.a, long.b, to / length)) };
}

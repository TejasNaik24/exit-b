import type { Plan } from "../motion/ways";
import { distance, fromLine } from "./geometry";
import type { FloorDoor, FloorExit, Wall, XY } from "./types";

// What the walls, doors and exits look like when you stand between them. The map only says where they are. How high everything is
// comes from the width of the hallway, because that's the one real size we can guess.

/** A box that stands on a line on the floor. `from` and `to` are heights. It never gets higher than the walls are at that moment. */
export type Box = { a: XY; b: XY; wide: number; from: number; to: number; kind: "wall" | "frame" | "lamp" };
export type Doorway = { a: XY; b: XY; text: string | null; /** The middle of its number sign, which sticks out into the hallway. */ blade: XY; angle: number };
export type ExitDoor = { id: string; a: XY; b: XY; at: XY; angle: number; width: number };
export type Building = { boxes: Box[]; doors: Doorway[]; exits: ExitDoor[]; heights: Heights };
export type Heights = { low: number; eye: number; door: number; wall: number };

const METER = 1.05; // Half a hallway is about this wide.
const WALL = 0.3; // All in half hallways from here on, so it fits every map.
const FRAME = { wide: 0.1, out: 0.42 };
const BLADE = 0.3; // From the middle of the wall to the middle of its sign.
const WIDEST_GAP = 2.6;
const BESIDE = 0.45; // A door this far beside a wall still stands in it.

export const heightsOf = (halfWidth: number): Heights => ({ low: 0.72 * halfWidth, eye: (1.62 / METER) * halfWidth, door: (2.1 / METER) * halfWidth, wall: (2.75 / METER) * halfWidth });

const ahead = ({ x, y }: XY, angle: number, by: number): XY => ({ x: x + Math.cos(angle) * by, y: y + Math.sin(angle) * by });

/** From where the wall before the door ends to where it goes on. `angle` is the direction of that wall. */
export function gapAt({ at, angle, width }: Pick<FloorDoor, "at" | "angle" | "width">, walls: Wall[], widest = 5): Wall {
  const line = { a: at, b: ahead(at, angle, 1) };
  let [before, after] = [-Infinity, Infinity];
  let [besideBefore, besideAfter]: (number | null)[] = [null, null];
  for (const { a, b } of walls) {
    const [p, q] = [fromLine(a, line), fromLine(b, line)];
    if (Math.abs(p.right - q.right) > 0.15 * Math.abs(p.along - q.along) || Math.abs(p.right) > BESIDE + 0.3) continue;
    const [start, end] = [Math.min(p.along, q.along), Math.max(p.along, q.along)];
    const isBefore = (start + end) / 2 < 0;
    if (isBefore && end > before) [before, besideBefore] = [end, p.right];
    if (!isBefore && start < after) [after, besideAfter] = [start, p.right];
  }
  const beside = [besideBefore, besideAfter].filter((right) => right !== null);
  const isFine = after - before > 0.4 * width && after - before < widest && before < 0.3 * width && after > -0.3 * width;
  const [from, to] = isFine ? [before, after] : [-width / 2, width / 2];
  const middle = ahead(at, angle + Math.PI / 2, beside.length > 0 ? beside.reduce((sum, right) => sum + right, 0) / beside.length : 0);
  return { a: ahead(middle, angle, from), b: ahead(middle, angle, to) };
}

/** Doors that stand close together have a short piece of wall between them, which is too short to be found on the photo. */
export function between(doors: Pick<FloorDoor, "at" | "angle" | "width">[], walls: Wall[], half: number): Wall[] {
  const gaps = doors.map((door) => gapAt(door, walls, WIDEST_GAP * half));
  return gaps.flatMap(({ a, b }, i) => gaps.flatMap((next, j) => {
    if (i === j || Math.cos(doors[i].angle - doors[j].angle) < 0.99) return [];
    const { along, right } = fromLine(next.a, { a, b });
    const long = along - distance(a, b);
    if (Math.abs(right) > 0.5 * half || long < 0.05 || long > 1.2 * half) return [];
    const middle = { x: (b.x + next.a.x) / 2, y: (b.y + next.a.y) / 2 };
    const isThere = walls.some((wall) => {
      const spot = fromLine(middle, wall);
      return Math.abs(Math.sin(Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x) - doors[i].angle)) < 0.2 && Math.abs(spot.right) < 0.3 * half && spot.along > 0 && spot.along < distance(wall.a, wall.b);
    });
    return isThere ? [] : [{ a: b, b: next.a }];
  }));
}

/** Everything that stands. */
export function buildingOf({ sign, floor }: Pick<Plan, "sign" | "floor">): Building {
  const { halfWidth: half } = floor;
  const traced = aligned(floor.walls, 0.25 * half);
  const walls = [...traced, ...between(floor.doors, traced, half)];
  const heights = heightsOf(half);
  const [wide, post, out] = [WALL * half, FRAME.wide * half, FRAME.out * half];
  // A very short piece can end up inside the wall it runs into. Then nothing is left of it.
  const gaps = floor.doors.map((door) => gapAt(door, walls, WIDEST_GAP * half));
  const doorEnds = gaps.flatMap(({ a, b }) => [a, b]);
  const boxes = walls.map((wall): Box => ({ ...closed(wall, walls, wide, doorEnds), wide, from: 0, to: heights.wall, kind: "wall" })).filter(({ a, b }) => distance(a, b) > 0.05);

  /** The piece of wall above a door, and the frame around it. */
  const frame = ({ a, b }: Wall, kind: Box["kind"]) => {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    boxes.push({ a, b, wide, from: heights.door, to: heights.wall, kind: "wall" });
    boxes.push({ a, b: ahead(a, angle, post), wide: out, from: 0, to: heights.door, kind }, { a: ahead(b, angle, -post), b, wide: out, from: 0, to: heights.door, kind });
    boxes.push({ a, b, wide: out, from: heights.door - post, to: heights.door, kind });
  };
  const doors = floor.doors.map((door, i): Doorway => {
    const gap = gaps[i];
    frame(gap, "frame");
    const middle = { x: (gap.a.x + gap.b.x) / 2, y: (gap.a.y + gap.b.y) / 2 };
    return { ...gap, text: sign.doors[i].label, blade: ahead(middle, door.angle + Math.PI / 2, BLADE * half + wide / 2), angle: door.angle };
  });
  const exits = floor.exits.filter(({ isWayOut }) => isWayOut).map((exit) => {
    const gap = exitGap(exit, walls, half);
    boxes.push({ ...gap, wide, from: heights.door, to: heights.wall, kind: "wall" });
    return { id: exit.id, ...gap, at: { x: (gap.a.x + gap.b.x) / 2, y: (gap.a.y + gap.b.y) / 2 }, angle: exit.angle, width: distance(gap.a, gap.b) };
  });
  return { boxes, doors, exits, heights };
}

/** Pieces of the same wall, in one line. On the photo they are off by a pixel or two, and up close that would be a step in the wall. Only for walls along the map's own directions. */
export function aligned(walls: Wall[], off: number): Wall[] {
  const result = walls.map(({ a, b }) => ({ a: { ...a }, b: { ...b } }));
  for (const [along, across] of [["x", "y"], ["y", "x"]] as const) {
    const level = result.filter(({ a, b }) => Math.abs(a[across] - b[across]) < 0.01 * Math.abs(a[along] - b[along])).sort((p, q) => p.a[across] - q.a[across]);
    let row: Wall[] = [];
    const close = () => {
      const long = ({ a, b }: Wall) => Math.abs(a[along] - b[along]);
      const middle = row.reduce((sum, wall) => sum + ((wall.a[across] + wall.b[across]) / 2) * long(wall), 0) / row.reduce((sum, wall) => sum + long(wall), 0);
      if (row.length > 1) for (const { a, b } of row) a[across] = b[across] = middle;
      row = [];
    };
    for (const wall of level) {
      if (row.length > 0 && wall.a[across] - row[0].a[across] > off) close();
      row.push(wall);
    }
    if (row.length > 0) close();
  }
  return result;
}

const exitGap = ({ at, angle, width }: FloorExit, walls: Wall[], halfWidth: number) => gapAt({ at, angle: angle + Math.PI / 2, width }, walls, WIDEST_GAP * halfWidth);

/** Where two walls meet, they close the corner. One that runs into the side of another ends inside it. An end that stands free or at a door stays where it is, so no door gets narrower. */
export function closed({ a, b }: Wall, walls: Wall[], wide: number, doorEnds: XY[] = []): Wall {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  /** `out`: 1 if the wall goes on in its own direction at this end, -1 at the other one. */
  const end = (p: XY, out: number): XY => {
    if (doorEnds.some((q) => distance(p, q) < 0.05)) return p;
    for (const other of walls) {
      const turned = Math.sin(angle - Math.atan2(other.b.y - other.a.y, other.b.x - other.a.x));
      if (Math.abs(turned) < 0.3) continue;
      const { along, right } = fromLine(p, other);
      const long = distance(other.a, other.b);
      if (Math.abs(right) >= wide || along <= -wide || along >= long + wide) continue;
      const isCorner = along < wide / 2 || along > long - wide / 2;
      return ahead(p, angle, -right / turned + (isCorner ? (out * wide) / 2 : 0));
    }
    return p;
  };
  return { a: end(a, -1), b: end(b, 1) };
}

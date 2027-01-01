import { BARRIER, barrierHeight } from "./blockage";
import { project } from "./camera";
import type { Blockage, Camera, FloorDoor, Rect, Size, XY } from "./types";

export type Label = {
  id: string;
  /** The pixel it belongs to, or null if that's behind the camera. */
  at: XY | null;
  /** It may only stand on this side, as a direction on the screen. So a room's number never ends up across the hallway. */
  toward?: XY | null;
  size: Size;
  /** It has to be seen, so it may also stand further away. */
  must: boolean;
  /** It stands right on its place, like a doorway. It comes first, and nothing moves it. */
  isFixed?: boolean;
};

/** `x` and `y` are the top left corner. `spot` is null if there was no room, so it's hidden. */
export type Placed = { id: string; x: number; y: number; spot: number | null };

export type Space = {
  /** What no panel covers. */
  free: Rect;
  /** Nothing may cover these, like the dot. */
  keepClear: Rect[];
  /** Labels would rather not cover these. `half` is how far a line reaches to both sides. */
  lines: { points: XY[]; half: number }[];
  /** Where the labels are now. They stay in their spot while there's room, so they don't jump while the floor moves. */
  before: Placed[];
};

// Screen pixels.
const GAP = 4;
const TO_EDGE = 6;
const OFF_SCREEN = 24;
const DISTANCES = [12, 24, 42, 64, 90, 120];
const NEAR = 2; // Only the first distances, for labels that can be left out.
const LINE_COST = 0.35; // For each pixel of line it covers.
const TOWARD = 0.35; // How exactly a label has to stand in its direction. 1 is exactly, 0 is a quarter turn off.

/**
 * All sides a label can stand on. `in` is the point of the label that is closest to its place, from 0 to 1.
 * `to` is the way from the place to there. Above looks best, because signs hang above doors.
 */
const SIDES: { in: [number, number]; to: [number, number]; cost: number }[] = [
  { in: [0.5, 1], to: [0, -1], cost: 0 },
  { in: [0.15, 1], to: [0, -1], cost: 3 },
  { in: [0.85, 1], to: [0, -1], cost: 3 },
  { in: [0, 1], to: [0.7, -0.7], cost: 4 },
  { in: [1, 1], to: [-0.7, -0.7], cost: 4 },
  { in: [0, 0.5], to: [1, 0], cost: 5 },
  { in: [1, 0.5], to: [-1, 0], cost: 5 },
  { in: [0.5, 0], to: [0, 1], cost: 9 },
  { in: [0, 0], to: [0.7, 0.7], cost: 10 },
  { in: [1, 0], to: [-0.7, 0.7], cost: 10 },
  { in: [0.15, 0], to: [0, 1], cost: 11 },
  { in: [0.85, 0], to: [0, 1], cost: 11 },
];

/** Finds a spot for every label, the most important one first. No two touch. */
export function placeLabels(labels: Label[], { free, keepClear, lines, before }: Space): Placed[] {
  const standing = (at: XY, size: Size): Rect => ({ x: at.x - size.width / 2, y: at.y - size.height, ...size });
  const taken = [...keepClear, ...labels.flatMap(({ at, size, isFixed }) => (isFixed && at && isIn(at, free) ? [standing(at, size)] : []))];
  return labels.map(({ id, at, toward, size, must, isFixed }) => {
    if (isFixed && at && isIn(at, free)) {
      const { x, y } = standing(at, size);
      return { id, x, y, spot: 0 };
    }
    const spot = at && isIn(at, free) ? bestSpot(at) : null;
    if (!at || spot === null) return { id, x: 0, y: 0, spot: null };
    const box = boxAt(spot, at, size);
    taken.push(box);
    return { id, x: box.x, y: box.y, spot };

    function bestSpot(at: XY): number | null {
      const isFree = (box: Rect) => isToward(box, at, toward) && fitsIn(box, free) && taken.every((other) => !touch(box, other));
      const last = before.find((one) => one.id === id)?.spot ?? null;
      if (last !== null && isFree(boxAt(last, at, size))) return last;

      let best: { spot: number; cost: number } | null = null;
      for (let spot = 0; spot < SIDES.length * (must ? DISTANCES.length : NEAR); spot++) {
        let cost = SIDES[spot % SIDES.length].cost + DISTANCES[Math.floor(spot / SIDES.length)];
        if (best && cost >= best.cost) continue;
        const box = boxAt(spot, at, size);
        if (!isFree(box)) continue;
        for (const { points, half } of lines) cost += LINE_COST * lengthInside(points, grow(box, half));
        if (!best || cost < best.cost) best = { spot, cost };
      }
      return best && best.spot;
    }
  });
}

/** Where a room's number belongs: at its door, on the side of the room. */
export function atDoor({ at, angle }: FloorDoor, height: number, camera: Camera, screen: Size): Pick<Label, "at" | "toward"> {
  const on = (x: number, y: number) => project(camera, [x, height, y], screen);
  const [door, room] = [on(at.x, at.y), on(at.x + Math.sin(angle), at.y - Math.cos(angle))];
  return { at: door, toward: door && room && { x: room.x - door.x, y: room.y - door.y } };
}

/** The box on the screen around the barrier, for `keepClear`. Use it before the barrier is up too, or a sign jumps when it comes. */
export function barrierBox(blockage: Blockage, halfWidth: number, wallHeight: number, camera: Camera, screen: Size): Rect | null {
  const { at, angle, wide } = blockage;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const ends = [-1, 1].map((end) => (end * BARRIER.zone) / 2);
  const corners = [-1, 1].flatMap((side) => [...ends.map((along) => [along, side * halfWidth, 0]), ...[0, barrierHeight(blockage, wallHeight)].map((up) => [0, (side * wide) / 2, up])].map(([along, right, up]) =>
    project(camera, [at.x + cos * along - sin * right, up, at.y + sin * along + cos * right], screen)));
  if (!corners.every((corner) => corner !== null)) return null;
  const [xs, ys] = [corners.map((corner) => corner.x), corners.map((corner) => corner.y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

function isToward({ x, y, width, height }: Rect, at: XY, toward?: XY | null) {
  if (!toward) return true;
  const [dx, dy] = [x + width / 2 - at.x, y + height / 2 - at.y];
  return dx * toward.x + dy * toward.y >= TOWARD * Math.hypot(dx, dy) * Math.hypot(toward.x, toward.y);
}

function boxAt(spot: number, at: XY, size: Size): Rect {
  const side = SIDES[spot % SIDES.length];
  const away = DISTANCES[Math.floor(spot / SIDES.length)];
  return { x: at.x + side.to[0] * away - side.in[0] * size.width, y: at.y + side.to[1] * away - side.in[1] * size.height, ...size };
}

const grow = ({ x, y, width, height }: Rect, by: number): Rect => ({ x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by });

const isIn = ({ x, y }: XY, { x: left, y: top, width, height }: Rect) =>
  x > left - OFF_SCREEN && x < left + width + OFF_SCREEN && y > top - OFF_SCREEN && y < top + height + OFF_SCREEN;

const fitsIn = (p: Rect, q: Rect) =>
  p.x >= q.x + TO_EDGE && p.y >= q.y + TO_EDGE && p.x + p.width <= q.x + q.width - TO_EDGE && p.y + p.height <= q.y + q.height - TO_EDGE;

const touch = (p: Rect, q: Rect) =>
  p.x < q.x + q.width + GAP && q.x < p.x + p.width + GAP && p.y < q.y + q.height + GAP && q.y < p.y + p.height + GAP;

/** How much of a line is inside a box. */
function lengthInside(line: XY[], { x, y, width, height }: Rect) {
  let length = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    let [from, to] = [0, 1];
    for (const [start, step, low, high] of [[a.x, b.x - a.x, x, x + width], [a.y, b.y - a.y, y, y + height]]) {
      if (step === 0) {
        if (start < low || start > high) to = -1;
        continue;
      }
      const ends = [(low - start) / step, (high - start) / step];
      from = Math.max(from, Math.min(...ends));
      to = Math.min(to, Math.max(...ends));
    }
    if (to > from) length += (to - from) * Math.hypot(b.x - a.x, b.y - a.y);
  }
  return length;
}

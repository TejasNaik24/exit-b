import { distance } from "./geometry";
import type { Floor, FloorExit, Wall, XY } from "./types";

// Where the way ends at stairs, a few lines lie across it, like on every plan. That there are stairs comes from the map.
// How many steps they have, nobody knows, so it's always about the same few.

const APART = { least: 0.5, most: 0.65 }; // Floor units from one line to the next. Closer where there's little room.
const BEHIND = 0.55; // The first one lies this far behind the tip of the arrow.
const [LEAST, MOST] = [4, 6]; // Fewer don't look like stairs.
const AIR = { ahead: 0.25, beside: 0.1 }; // Up to the next wall. Steps go from wall to wall.
const NARROWEST = 0.6; // Of the width of a hallway.

/** The lines, in the order you'd step on them. None if there are no stairs, or if there's no room for them. */
export function stepsOf({ at, place, corners, angle, needsStairs, isWayOut }: FloorExit, { walls, outline, halfWidth }: Floor): Wall[] {
  if (!isWayOut || needsStairs !== true) return [];
  const before = corners.at(-1) ?? at;
  const far = distance(before, place);
  const ahead = far > 0.3 ? { x: (place.x - before.x) / far, y: (place.y - before.y) / far } : { x: Math.cos(angle), y: Math.sin(angle) };
  const [left, right] = [{ x: ahead.y, y: -ahead.x }, { x: -ahead.y, y: ahead.x }];
  const around = [...walls, ...outline.map((a, i) => ({ a, b: outline[(i + 1) % outline.length] }))];
  const on = (from: XY, way: XY, by: number) => ({ x: from.x + way.x * by, y: from.y + way.y * by });

  const long = freeWay(place, ahead, around) - BEHIND - AIR.ahead;
  const count = Math.min(MOST, Math.floor(long / APART.least) + 1);
  if (count < LEAST) return [];
  const apart = Math.min(APART.most, long / (count - 1));
  const middles = Array.from({ length: count }, (_, i) => on(place, ahead, BEHIND + i * apart));
  const [l, r] = [left, right].map((way) => Math.min(halfWidth, ...middles.map((middle) => freeWay(middle, way, around) - AIR.beside)));
  return l + r < NARROWEST * 2 * halfWidth ? [] : middles.map((middle) => ({ a: on(middle, left, l), b: on(middle, right, r) }));
}

/** How far it is from here to the next wall. */
function freeWay(from: XY, way: XY, walls: Wall[]): number {
  let nearest = Infinity;
  for (const { a, b } of walls) {
    const [x, y] = [b.x - a.x, b.y - a.y];
    const turn = way.x * y - way.y * x;
    if (Math.abs(turn) < 1e-9) continue;
    const far = ((a.x - from.x) * y - (a.y - from.y) * x) / turn;
    const share = ((a.x - from.x) * way.y - (a.y - from.y) * way.x) / turn;
    if (far > 0 && share >= -0.02 && share <= 1.02) nearest = Math.min(nearest, far);
  }
  return nearest;
}

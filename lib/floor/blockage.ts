import type { Route } from "../sign/route";
import { distance, fromLine } from "./geometry";
import { alongLine, drawLine } from "./line";
import type { Blockage, Floor, Line, XY } from "./types";

// Floor units.
const TRY_EVERY = 0.25;
const ENOUGH_ROOM = 8; // With this much room on all sides, more doesn't look any better.
const LEAST_ROOM = 2.5; // With less, it goes on the exit door.
const OFF_CORNER = 1; // From where the line starts to bend.

const BESIDE = { way: 1, hallway: 0.3 }; // What stays free next to the other way, and next to another hallway.

/**
 * How big it looks. Seen from above it has to stand out, so there are stripes on the floor around it, and in a narrow hallway
 * it reaches over the walls. `high` is in wall heights, and `tall` is how high it is at least for how wide it is.
 */
export const BARRIER = { high: 1.25, tall: 0.4, wide: 5, thick: 1, zone: 5 };

/** In a narrow hallway the walls are low, so there it sticks out more. */
export const barrierHeight = ({ wide }: Pick<Blockage, "wide">, wallHeight: number) => Math.max(BARRIER.high * wallHeight, BARRIER.tall * wide);

/** How long the barrier itself is. If it doesn't reach over the walls, it fits between them. */
export const barrierLength = ({ wide }: Blockage, halfWidth: number, wallWidth: number) => (wide > 2 * halfWidth ? wide : wide - wallWidth);

/** Something in the way to Exit A, where the way to Exit B isn't touched. */
export function placeBlockage(a: Route, b: Route | null, floor: Floor): Blockage {
  const line = drawLine(a, floor);
  const other = b && drawLine(b, floor);
  const spots = line ? spotsOn(line, other, floor.start!) : [];
  const wideAt = (at: XY) => {
    const away = floor.hallways.map(({ a, b }) => toLine(at, [a, b])).filter((distance) => distance > floor.halfWidth);
    const room = Math.min(...away.map((distance) => distance - floor.halfWidth - BESIDE.hallway), other ? toLine(at, other.points) - BESIDE.way : Infinity);
    return Math.max(2 * floor.halfWidth, Math.min(BARRIER.wide, 2 * room));
  };
  // With enough room everywhere, the middle of a straight piece looks best.
  const value = ({ room, toCorner }: Spot) => room + 0.01 * toCorner;
  const [best] = spots.sort((p, q) => value(q) - value(p));
  if (line && best) {
    const place = alongLine(line, best.along);
    return { ...place, along: best.along, onExit: false, wide: wideAt(place.at) };
  }
  const exit = floor.exits.find(({ id }) => id === a.destination.id)!;
  return { at: exit.at, angle: exit.angle, along: line?.door ?? 0, onExit: true, wide: wideAt(exit.at) };
}

type Spot = { along: number; room: number; toCorner: number };

/** Every place straight across a hallway, with room to you, to the exit and to the other line. */
function spotsOn(line: Line, other: Line | null, start: XY): Spot[] {
  const angles = line.points.slice(1).map((p, i) => Math.atan2(p.y - line.points[i].y, p.x - line.points[i].x));
  const bends = line.walked.filter((_, i) => i > 0 && i < angles.length && Math.abs(Math.sin(angles[i] - angles[i - 1])) > 0.02);
  const spots: Spot[] = [];
  for (let along = line.room + TRY_EVERY; along < line.door; along += TRY_EVERY) {
    const { at } = alongLine(line, along);
    const room = Math.min(distance(at, start), 1.2 * (line.door - along), other ? toLine(at, other.points) : Infinity, ENOUGH_ROOM);
    const toCorner = Math.min(line.door - along, along, ...bends.map((bend) => Math.abs(bend - along)));
    if (room >= LEAST_ROOM && toCorner >= OFF_CORNER) spots.push({ along, room, toCorner });
  }
  return spots;
}

function toLine(p: XY, points: XY[]) {
  return Math.min(...points.slice(1).map((b, i) => {
    const a = points[i];
    const { along, right } = fromLine(p, { a, b });
    return Math.hypot(Math.max(0, -along, along - distance(a, b)), right);
  }));
}

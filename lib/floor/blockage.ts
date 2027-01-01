import type { Route } from "../sign/route";
import { distance, fromLine } from "./geometry";
import { alongLine, drawLine } from "./line";
import type { Blockage, Floor, Line, XY } from "./types";

// Floor units.
const TRY_EVERY = 0.25;
const ENOUGH_ROOM = 8; // With this much room on all sides, more doesn't look any better.
const LEAST_ROOM = 2.5; // With less, it goes on the exit door.
const OFF_CORNER = 1; // From where the line starts to bend.

/** How big it looks. Seen from above it has to stand out, so there are stripes on the floor around it. `high` is in wall heights. */
export const BARRIER = { high: 1.25, thick: 1, zone: 5 };

/** Something in the way to Exit A, where the way to Exit B isn't touched. */
export function placeBlockage(a: Route, b: Route | null, floor: Floor): Blockage {
  const line = drawLine(a, floor);
  const spots = line ? spotsOn(line, b && drawLine(b, floor), floor.start!) : [];
  // With enough room everywhere, the middle of a straight piece looks best.
  const value = ({ room, toCorner }: Spot) => room + 0.01 * toCorner;
  const [best] = spots.sort((p, q) => value(q) - value(p));
  if (line && best) return { ...alongLine(line, best.along), along: best.along, onExit: false };

  const exit = floor.exits.find(({ id }) => id === a.destination.id)!;
  return { at: exit.at, angle: exit.angle, along: line?.door ?? 0, onExit: true };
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

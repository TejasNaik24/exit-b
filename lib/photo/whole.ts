import type { XY } from "../floor/types";
import { degreesApart, distanceToHallways, distanceToLine, endsOf, pointOn, seenFrom, type Bar, type Hallway } from "./geometry";

// Do the walls look like a whole building? With a gap in the outside, or walls that stop in the middle of nowhere,
// they look broken. All sizes are pixels of the straightened map, 10 for each floor unit.

// On the 24 saved readings, the good ones miss up to 8 pixels of their edge, and the others about 60 or more.
const MISSING_EDGE = 30; // About a door.
// The good ones have up to 0.7% of such ends, and the most broken ones 7% or more.
const OPEN_ENDS = 0.03;

const STEP = 4;
const NEAR_EDGE = 14; // The outline is a bit simpler than the walls.
const SAME_WAY = 25; // Degrees.
const CORNER = 5;
const BESIDE_HALLWAY = 1.5; // Times half a hallway. Openings are normal there: doors, and where it leads out.

const ROOM_WALL = 50; // Shorter ones can be fittings, such as a counter.
const TOUCHING = 12;
const WIDEST_DOOR = 45;
const OTHER_SIDE = 6; // How exactly the wall goes on behind a door.

export function looksWhole(walls: Bar[], outline: XY[], hallways: Hallway[], halfWidth: number): boolean {
  return missingEdge(walls, outline, hallways, halfWidth) <= MISSING_EDGE && openEnds(walls, hallways, halfWidth) <= OPEN_ENDS;
}

/** How much of the building's edge has no wall along it. */
export function missingEdge(walls: Bar[], outline: XY[], hallways: Hallway[], halfWidth: number): number {
  return outline.reduce((missing, from, i) => {
    const to = outline[(i + 1) % outline.length];
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const [length, angle] = [Math.hypot(dx, dy), Math.atan2(dy, dx)];
    const steps = Math.max(1, Math.round(length / STEP));
    const isMissing = (_: unknown, step: number) => {
      const place = { x: from.x + (dx * (step + 0.5)) / steps, y: from.y + (dy * (step + 0.5)) / steps };
      if (distanceToHallways(place, hallways) <= BESIDE_HALLWAY * halfWidth + NEAR_EDGE) return false;
      return !walls.some((wall) => runsAlong(wall, place, angle));
    };
    return missing + (Array.from({ length: steps }).filter(isMissing).length * length) / steps;
  }, 0);
}

function runsAlong(wall: Bar, place: XY, angle: number): boolean {
  if (degreesApart(wall.angle, angle) > SAME_WAY) return false;
  const { along, beside } = seenFrom(wall, place);
  return Math.abs(along) <= wall.length / 2 + CORNER && Math.abs(beside) <= wall.thickness / 2 + NEAR_EDGE;
}

/** The share of wall ends that meet no other wall, no hallway, and no wall on the other side of a door either. */
export function openEnds(walls: Bar[], hallways: Hallway[], halfWidth: number): number {
  const long = walls.filter(({ length }) => length >= ROOM_WALL);
  const isOpen = (wall: Bar, end: 1 | -1) => {
    const others = walls.filter((other) => other !== wall);
    const isWall = (past: number, within: number) => {
      const place = pointOn(wall, end * (wall.length / 2 + past));
      return others.some((other) => distanceTo(other, place) <= within);
    };
    if (isWall(0, TOUCHING)) return false;
    if (distanceToHallways(pointOn(wall, (end * wall.length) / 2), hallways) <= BESIDE_HALLWAY * halfWidth) return false;
    for (let past = 2; past <= WIDEST_DOOR; past += 2) if (isWall(past, OTHER_SIDE)) return false;
    return true;
  };
  const open = long.flatMap((wall) => [isOpen(wall, -1), isOpen(wall, 1)]).filter(Boolean).length;
  return long.length > 0 ? open / (2 * long.length) : 1;
}

function distanceTo(wall: Bar, place: XY): number {
  const { a, b } = endsOf(wall);
  return distanceToLine(place, a, b) - wall.thickness / 2;
}

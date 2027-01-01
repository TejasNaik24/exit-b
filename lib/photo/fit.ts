import type { XY } from "../floor/types";
import { degreesApart, distanceToLine, pointOn, seenFrom, type Bar, type Hallway } from "./geometry";
import { percentile } from "./pixels";

// How well the printed walls fit what Gemini read. All sizes are pixels of the straightened map, 10 for each floor unit.

const STEP = 6; // Between two places along a hallway.
const FURTHEST_WALL = 90;
const PARALLEL = 14; // Degrees.
const ON_THE_LINE = 4;
const WALL_DEPTH = 8; // Where two walls meet, the end of one can stick out of the other a bit.

// The line of a hallway runs in its middle, so its walls are about equally far away on both sides. Where they aren't,
// one of them belongs to something else. Every place with two such walls is a vote for or against the usual width.
// On the saved readings, wrong widths win by up to 9% of all places, and right ones by 15% or more.
const CENTERED = 1.5; // The further side, in times of the closer one.
const SAME_WIDTH = 1.3;
const MAJORITY = 0.12; // Votes for it minus votes against it, as a share of all places.

const ACROSS = 35; // A wall at a steeper angle than this can be in the way.
const IN_THE_WAY = 0.08; // What each wall in the way costs, for each 1000 pixels of hallway.
const SAME_WALL = 12;

/** The first wall on one side of a hallway. */
type Side = { distance: number; isParallel: boolean } | null;
/** What stands on both sides of one place in a hallway. */
export type Place = { hallway: Hallway; left: Side; right: Side };

export type Fit = {
  /** The share of hallway sides with a wall along them, minus the walls in the way. */
  score: number;
  /** Half a hallway in pixels, or null when the places along the hallways don't agree. */
  halfWidth: number | null;
};

export function measureFit(lines: Bar[], hallways: Hallway[]): Fit {
  const walls = lines.filter((line) => !line.isBox && !isPrintedRoute(line, hallways));
  const places = lookAside(walls, hallways);
  const sides = places.flatMap(({ left, right }) => [left, right]);
  const along = sides.filter((side) => side?.isParallel).length / sides.length;
  const half = agreedHalfWidth(places);
  const length = hallways.reduce((sum, hallway) => sum + hallway.length, 0);
  const blocking = wallsInTheWay(walls, hallways, half);
  return { score: along - (IN_THE_WAY * blocking * 1000) / length, halfWidth: half };
}

/** A line along the middle of a hallway is the printed route, even in black. */
function isPrintedRoute(line: Bar, hallways: Hallway[]): boolean {
  let [inside, all] = [0, 0];
  for (let along = -line.length / 2; along <= line.length / 2; along += 3, all++) {
    const place = pointOn(line, along);
    if (hallways.some(({ from, to, angle }) => distanceToLine(place, from, to) < ON_THE_LINE && degreesApart(line.angle, angle) < 15)) inside++;
  }
  return inside > all / 2;
}

/** The first wall to the left and right of every place along the hallways. */
export function lookAside(walls: Bar[], hallways: Hallway[]): Place[] {
  return hallways.flatMap((hallway) => {
    const [cos, sin] = [Math.cos(hallway.angle), Math.sin(hallway.angle)];
    const places: Place[] = [];
    for (let along = Math.min(4, hallway.length / 2); along < hallway.length; along += STEP) {
      const place = { x: hallway.from.x + along * cos, y: hallway.from.y + along * sin };
      const look = (x: number, y: number): Side => {
        let [first, along] = [Infinity, Infinity];
        for (const wall of walls) {
          const distance = distanceAlong(place, { x, y }, wall);
          if (distance === null || distance > FURTHEST_WALL) continue;
          first = Math.min(first, distance);
          if (degreesApart(wall.angle, hallway.angle) <= PARALLEL) along = Math.min(along, distance);
        }
        if (first === Infinity) return null;
        return along <= first + WALL_DEPTH ? { distance: along, isParallel: true } : { distance: first, isParallel: false };
      };
      places.push({ hallway, left: look(sin, -cos), right: look(-sin, cos) });
    }
    return places;
  });
}

/** How far someone at `from` who looks in a direction sees until the wall starts, or null if they look past it. */
function distanceAlong(from: XY, direction: XY, wall: Bar): number | null {
  const start = seenFrom(wall, from);
  const next = seenFrom(wall, { x: from.x + direction.x, y: from.y + direction.y });
  const [stepAlong, stepBeside] = [next.along - start.along, next.beside - start.beside];
  const [halfLength, halfThickness] = [wall.length / 2, Math.max(1, wall.thickness) / 2];
  let [enter, leave] = [0, FURTHEST_WALL + 1];
  for (const [at, step, half] of [[start.along, stepAlong, halfLength], [start.beside, stepBeside, halfThickness]]) {
    if (Math.abs(step) < 1e-9) {
      if (Math.abs(at) > half) return null;
      continue;
    }
    const [one, other] = [(-half - at) / step, (half - at) / step];
    enter = Math.max(enter, Math.min(one, other));
    leave = Math.min(leave, Math.max(one, other));
  }
  return enter <= leave ? enter : null;
}

/** Half the distance between the walls on both sides, or null if the places along the hallways don't agree. */
function agreedHalfWidth(places: Place[]): number | null {
  const halves = places.flatMap(({ left, right }) => {
    if (!left?.isParallel || !right?.isParallel) return [];
    const [close, far] = [left.distance, right.distance].sort((p, q) => p - q);
    return close > 0 && far <= CENTERED * close ? [(close + far) / 2] : [];
  });
  if (halves.length === 0) return null;
  const usual = percentile(halves, 0.5);
  const votes = halves.filter((half) => half >= usual / SAME_WIDTH && half <= usual * SAME_WIDTH).length;
  return votes - (halves.length - votes) >= MAJORITY * places.length ? usual : null;
}

/** How many walls close a hallway: at a steep angle and across its middle, except where it ends at an exit or stairs. */
function wallsInTheWay(walls: Bar[], hallways: Hallway[], halfWidth: number | null): number {
  const half = Math.min(30, halfWidth ?? 15);
  const reach = Math.max(6, 0.55 * half);
  return hallways.reduce((count, hallway) => {
    const [cos, sin] = [Math.cos(hallway.angle), Math.sin(hallway.angle)];
    const [first, last] = hallway.leadsOut.map((isOut) => (isOut ? Math.max(20, 1.2 * half) : 0.3 * half));
    const crossings = walls.flatMap((wall) => {
      if (degreesApart(wall.angle, hallway.angle) < ACROSS) return [];
      const [wallCos, wallSin] = [Math.cos(wall.angle), Math.sin(wall.angle)];
      const turn = cos * wallSin - sin * wallCos;
      const [dx, dy] = [wall.x - hallway.from.x, wall.y - hallway.from.y];
      const along = (dx * wallSin - dy * wallCos) / turn;
      const onWall = (dx * sin - dy * cos) / turn;
      const isAcross = (wall.length / 2 - Math.abs(onWall)) * Math.abs(turn) >= reach;
      return isAcross && along >= first && along <= hallway.length - last ? [along] : [];
    });
    return count + crossings.sort((p, q) => p - q).filter((along, i, all) => i === 0 || along - all[i - 1] > SAME_WALL).length;
  }, 0);
}

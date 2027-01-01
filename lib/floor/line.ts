import type { Route } from "../sign/route";
import { distance, mix } from "./geometry";
import { move } from "./straighten";
import type { Floor, Line, XY } from "./types";

const CORNER = 1.6; // Floor units. Corners are rounded from this far before to this far after.
const CORNER_PIECES = 8;

/** The line someone walks along. null if they are already there. */
export function drawLine(route: Route, floor: Floor): Line | null {
  if (!floor.start || !floor.entry || !floor.seen.start) return null;
  if (route.steps.every(({ turn }) => turn === "arrive")) return null;

  const stops = route.nodeIds.slice(1).map((id, i) => ({ at: placeOf(id, floor), seen: move(floor.straight.toFloor, route.points[i + 1]) }));
  const exit = floor.exits.findIndex(({ id }) => id === route.destination.id);
  if (exit >= 0) stops[stops.length - 1].at = floor.exits[exit].at;
  // The first bit has no length for someone in a hallway. But in the photo, the dot is often beside it.
  const way = [
    { at: floor.start, seen: floor.seen.start },
    { at: floor.entry, seen: move(floor.straight.toFloor, route.points[0]) },
    ...stops,
  ];

  const walked = [0];
  for (let i = 1; i < way.length; i++) walked.push(walked[i - 1] + distance(way[i - 1].at, way[i].at));
  const length = walked[walked.length - 1];
  const room = walked[1];

  const line: Line = {
    points: [], seen: [], walked: [], length, room,
    stretches: route.steps.map(({ stretch }) => (stretch ? [walked[stretch[0] + 1], walked[stretch[1] + 1]] : [0, room])),
  };
  const add = (at: XY, seen: XY, along: number) => {
    line.points.push(at);
    line.seen.push(seen);
    line.walked.push(along);
  };
  way.forEach(({ at, seen }, i) => {
    const [before, after] = [way[i - 1], way[i + 1]];
    const reach = before && after ? Math.min(CORNER, (walked[i] - walked[i - 1]) / 2, (walked[i + 1] - walked[i]) / 2) : 0;
    if (reach === 0 || isStraight(before.at, at, after.at)) return add(at, seen, walked[i]);
    const [into, out] = [reach / (walked[i] - walked[i - 1]), reach / (walked[i + 1] - walked[i])];
    const curve = (p: XY, corner: XY, q: XY, t: number) => {
      const [from, to] = [mix(corner, p, into), mix(corner, q, out)];
      return mix(mix(from, corner, t), mix(corner, to, t), t);
    };
    for (let piece = 0; piece <= CORNER_PIECES; piece++) {
      const t = piece / CORNER_PIECES;
      add(curve(before.at, at, after.at, t), curve(before.seen, seen, after.seen, t), walked[i] - reach + 2 * reach * t);
    }
  });
  return line;
}

function placeOf(id: string, { hallways }: Floor): XY {
  const hallway = hallways.find(({ from, to }) => from === id || to === id)!;
  return hallway.from === id ? hallway.a : hallway.b;
}

function isStraight(p: XY, q: XY, r: XY) {
  const turn = (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
  const isAhead = (q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y) > 0;
  return isAhead && Math.abs(turn) < 1e-3 * distance(p, q) * distance(q, r);
}

/** Where someone is after walking this far, and which way they look. */
export function alongLine({ points, walked }: Pick<Line, "points" | "walked">, along: number): { at: XY; angle: number } {
  let i = 1;
  while (i < points.length - 1 && walked[i] < along) i++;
  while (i > 1 && walked[i] === walked[i - 1]) i--;
  while (i < points.length - 1 && walked[i] === walked[i - 1]) i++;
  const [a, b] = [points[i - 1], points[i]];
  const size = walked[i] - walked[i - 1];
  const share = size === 0 ? 0 : Math.min(1, Math.max(0, (along - walked[i - 1]) / size));
  return { at: mix(a, b, share), angle: Math.atan2(b.y - a.y, b.x - a.x) };
}

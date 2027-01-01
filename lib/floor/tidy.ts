import { distance } from "./geometry";
import type { XY } from "./types";

// Gemini's points are a little off, so a straight hallway comes out slightly slanted. That's fine for
// directions, but it looks careless as a 3D floor. This only changes the drawing, never a route.

const LEVEL_WITHIN_DEGREES = 6;
// The last bit to an exit is short, so a small mistake makes it lean a lot.
const SHORT_END = { length: 12, degrees: 15 };
const FURTHEST_MOVE = 1.4; // Floor units, sideways and lengthwise each. Together that's just under 2.

/** Makes hallways that are almost level or upright exactly so. Real diagonals stay. */
export function tidy(places: ReadonlyMap<string, XY>, hallways: [string, string][]): Map<string, XY> {
  const length = ([from, to]: [string, string]) => distance(places.get(from)!, places.get(to)!);
  const longestFirst = [...hallways].sort((p, q) => length(q) - length(p));
  const isEnd = (id: string) => hallways.filter((hallway) => hallway.includes(id)).length === 1;
  const limits = longestFirst.map((hallway) => {
    return hallway.some(isEnd) && length(hallway) <= SHORT_END.length ? SHORT_END.degrees : LEVEL_WITHIN_DEGREES;
  });
  const xs = align("x", "y", places, longestFirst, limits);
  const ys = align("y", "x", places, longestFirst, limits);
  return new Map([...places.keys()].map((id) => [id, { x: xs.get(id)!, y: ys.get(id)! }]));
}

/** One coordinate for every place. Places joined by a hallway that hardly changes it share the same one. */
function align(axis: keyof XY, other: keyof XY, places: ReadonlyMap<string, XY>, hallways: [string, string][], limits: number[]) {
  const groups = new Map([...places.keys()].map((id) => [id, [id]]));
  const value = (id: string) => places.get(id)![axis];
  const mean = (ids: string[]) => ids.reduce((sum, id) => sum + value(id), 0) / ids.length;

  for (const [i, [from, to]] of hallways.entries()) {
    const [p, q] = [places.get(from)!, places.get(to)!];
    const lean = (Math.atan2(Math.abs(p[axis] - q[axis]), Math.abs(p[other] - q[other])) * 180) / Math.PI;
    if (lean > limits[i] || groups.get(from) === groups.get(to)) continue;
    const together = [...groups.get(from)!, ...groups.get(to)!];
    const middle = mean(together);
    if (together.some((id) => Math.abs(value(id) - middle) > FURTHEST_MOVE)) continue;
    for (const id of together) groups.set(id, together);
  }
  return new Map([...groups].map(([id, ids]) => [id, mean(ids)]));
}

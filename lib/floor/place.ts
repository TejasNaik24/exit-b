import { edgesOf, fitCamera, project } from "./camera";
import { isInside } from "./geometry";
import type { Floor, Rect, Size, View, XY } from "./types";

// The building fills the whole window, and the words stand where it leaves room. So first we look where that is.

const AIR = 26; // Pixels between the words and the building.
const SIGN = { width: 130, height: 46 }; // Around each way out, its sign needs this much.

const SMALLER = [1, 0.96, 0.92, 0.88, 0.84, 0.8, 0.76, 0.72, 0.68];

/** Where the building can be as big as possible, and no word covers it. `free` is the window without its margins. */
export function roomFor(floor: Floor, view: View, wallHeight: number, screen: Size, free: Rect, words: Rect): Rect {
  const edges = edgesOf(floor, wallHeight);
  const right = words.x + words.width + AIR;
  const spaces: Rect[] = [
    { ...free, x: right, width: free.x + free.width - right },
    { ...free, height: words.y - AIR - free.y },
  ].filter(({ width, height }) => width > 80 && height > 80);
  /** What the building covers there, and how large it is from corner to corner. */
  const see = (space: Rect) => {
    const camera = fitCamera(edges, view, screen, space);
    const on = (height: number) => ({ x, y }: XY) => project(camera, [x, height, y], screen);
    const shape = [0, wallHeight].map((height) => (floor.outline ?? []).flatMap((p) => on(height)(p) ?? []));
    const signs = floor.exits.filter(({ isWayOut }) => isWayOut).flatMap(({ at }) => on(wallHeight)(at) ?? []);
    const all = edges.flatMap(([x, height, y]) => on(height)({ x, y }) ?? []);
    const span = (values: number[]) => Math.max(...values) - Math.min(...values);
    const long = Math.hypot(span(all.map(({ x }) => x)), span(all.map(({ y }) => y)));
    return { shape, signs, long };
  };
  // Across the whole window, only if its outline leaves the corner with the words free. It may get a little smaller for that.
  const taken = { x: words.x - AIR, y: words.y - AIR, width: words.width + 2 * AIR, height: words.height + 2 * AIR };
  const isClear = ({ shape, signs }: ReturnType<typeof see>) => shape.every((points) => points.length > 2 && !touches(points, taken))
    && signs.every(({ x, y }) => x + SIGN.width / 2 < taken.x || x - SIGN.width / 2 > taken.x + taken.width || y + SIGN.height / 2 < taken.y || y - SIGN.height / 2 > taken.y + taken.height);
  const wide = floor.outline ? SMALLER.map((share) => ({ ...free, width: free.width * share, x: free.x + free.width * (1 - share), height: free.height * share })) : [];
  const fits = [...wide.filter((space) => isClear(see(space))).slice(0, 1), ...spaces];
  if (fits.length === 0) return free;
  return fits.map((space) => ({ space, long: see(space).long })).reduce((p, q) => (q.long > p.long ? q : p)).space;
}

/** Whether a shape and a box share any place. */
function touches(points: XY[], { x, y, width, height }: Rect): boolean {
  const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  if (corners.some((corner) => isInside(points, corner)) || points.some((p) => p.x > x && p.x < x + width && p.y > y && p.y < y + height)) return true;
  return points.some((p, i) => corners.some((corner, k) => cross(p, points[(i + 1) % points.length], corner, corners[(k + 1) % 4])));
}

function cross(a: XY, b: XY, c: XY, d: XY): boolean {
  const side = (p: XY, q: XY, r: XY) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

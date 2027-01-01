import { floorAt, project } from "./camera";
import { pointAt, spotAt } from "./doors";
import { distance, isInside, mix } from "./geometry";
import type { Camera, Floor, Size, XY } from "./types";

// On a map without a dot, people say where they are. With the keys they move a mark there.

const STEP = 3; // About as far as from one door to the next.
/** In pixels, so the direction is the one on the screen. */
const KEYS = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

export type MarkKey = keyof typeof KEYS;
export const isMarkKey = (key: string): key is MarkKey => key in KEYS;

/** In the hallway closest to the middle of the building. */
export function firstMark({ outline, hallways }: Pick<Floor, "outline" | "hallways">): XY {
  const [xs, ys] = [outline.map(({ x }) => x), outline.map(({ y }) => y)];
  const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return hallways.length > 0 ? pointAt({ ...spotAt(middle, hallways), past: 0, right: 0 }, hallways) : middle;
}

/** One step the way the arrow points. At the edge of the building it stays. */
export function moveMark(mark: XY, key: MarkKey, camera: Camera, screen: Size, outline: XY[]): XY {
  const from = project(camera, [mark.x, 0, mark.y], screen);
  const to = from && floorAt(camera, { x: from.x + KEYS[key].x, y: from.y + KEYS[key].y }, screen);
  const next = to ? mix(mark, to, STEP / distance(mark, to)) : mark;
  return isInside(outline, next) ? next : mark;
}

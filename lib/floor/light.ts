import { distance } from "./geometry";
import type { Floor, Rect } from "./types";

const TOP_LEFT = Math.atan2(-4, -3);
const IN_THE_MIDDLE = 6; // Floor units. Closer than that, an exit isn't on any side.

export function boxOf(points: { x: number; y: number }[]): Rect {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/**
 * Light comes in through the way out. This is the direction to look in to see it, from the middle of the building.
 * In radians, 0 is to the right, a quarter turn is down. Without an exit it comes from the top left.
 */
export function lightFrom({ outline, exits }: Pick<Floor, "outline" | "exits">, exitId: string | null): number {
  const exit = exits.find(({ id }) => id === exitId);
  if (!exit) return TOP_LEFT;
  const { x, y, width, height } = boxOf(outline);
  const middle = { x: x + width / 2, y: y + height / 2 };
  return distance(middle, exit.at) < IN_THE_MIDDLE ? exit.angle : Math.atan2(exit.at.y - middle.y, exit.at.x - middle.x);
}

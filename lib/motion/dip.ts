import type { Moment } from "./moment";

/** How far the light in the building is down, from 0 to 1. It goes when the way is blocked, and comes back with the next one. */
export function dipAt({ blockages, ways }: Pick<Moment, "blockages" | "ways">): number {
  const blocked = Math.max(0, ...blockages.map(({ amount }) => amount));
  const way = Math.max(0, ...ways.map(({ from, to }) => to - from));
  return blocked * (1 - way);
}

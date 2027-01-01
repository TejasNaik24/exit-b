import { findRoute, type Route } from "./route";
import type { Sign } from "./schema";

/**
 * The way out when the exit `route` leads to can't be used, or null if no other exit is left.
 * Give it the same `noStairs` that `route` was found with.
 *
 * An exit can have more than one way in, so this blocks the last stretch of each route that still
 * ends there. The stretch comes from `nodeIds`, where someone standing in the exit's own hallway is
 * a stop of their own: blocking the whole hallway instead would trap them.
 */
export function findBackup(
  sign: Sign,
  size: { width: number; height: number },
  route: Route,
  { noStairs = false }: { noStairs?: boolean } = {},
): Route | null {
  const blockedEdges: [string, string][] = [];
  let next: Route | null = route;
  while (next && next.destination.id === route.destination.id) {
    const [from, to] = next.nodeIds.slice(-2);
    blockedEdges.push([from, to]);
    next = findRoute(sign, size, { blockedEdges, noStairs, ignorePrinted: true });
  }
  return next;
}

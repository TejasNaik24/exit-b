import { distance } from "./geometry";
import type { Floor, XY } from "./types";
import { closestOn, lengthOf, wayThrough } from "./way";

// For a design that shows the way with light: it comes in through an exit and runs through the hallways. It gets weaker
// on the way and at every corner. So it's brightest where the way ends, wherever you stand.

// Floor units.
const FADE = 90; // After that far, a third of it is left.
const AROUND = 3; // This far after a corner it's as dark as it gets there. So there's no hard edge.
const TURN = 0.7; // What's left after a right-angled corner.

/** How the light gets into a hallway at one end: how bright it is before the corner and after it. `skip` is what lies behind the door. */
type Entry = { before: number; after: number; skip: number };

/** Says how much of an exit's light gets to a place in a hallway, from 0 to 1. */
export function glowFrom({ hallways, exits }: Pick<Floor, "hallways" | "exits">, exitId: string): (p: XY) => number {
  const exit = exits.find(({ id }) => id === exitId);
  if (!exit) return () => 0;
  // Every hallway twice, once from each end.
  const runs = hallways.flatMap((hallway) => {
    const way = wayThrough(hallway, exits);
    return [{ from: hallway.from, to: hallway.to, way }, { from: hallway.to, to: hallway.from, way: [...way].reverse() }];
  }).map((run) => ({ ...run, length: lengthOf(run.way), entry: null as Entry | null }));

  const lightIn = ({ before, after, skip }: Entry, along: number) => {
    const turned = Math.min(1, along / AROUND);
    return (before + (after - before) * turned) * Math.exp(-Math.max(0, along - skip) / FADE);
  };

  const open = runs.filter(({ from }) => from === exitId);
  for (const run of open) run.entry = { before: 1, after: 1, skip: closestOn(run.way, exit.at).along };
  for (const run of open) {
    const end = lightIn(run.entry!, run.length);
    for (const next of runs) {
      if (next.from !== run.to || (next.to === run.from && next.length === run.length)) continue;
      const after = end * kept(run.way, next.way);
      if (after <= (next.entry?.after ?? 0) + 1e-6) continue;
      next.entry = { before: end, after, skip: 0 };
      open.push(next); // It may have been there before, with less light.
    }
  }

  return (p) => {
    const spots = runs.map(({ way, entry }) => ({ entry, ...closestOn(way, p) }));
    const nearest = Math.min(...spots.map(({ away }) => away));
    return Math.max(0, ...spots.filter(({ away }) => away < nearest + 0.01).map(({ entry, along }) => (entry ? lightIn(entry, along) : 0)));
  };
}

/** The share that goes on from the end of one way into the next. Straight on, it's all of it. */
function kept(way: XY[], next: XY[]): number {
  const [[a, b], [c, d]] = [way.slice(-2), next];
  const sizes = distance(a, b) * distance(c, d);
  const straight = sizes === 0 ? 1 : ((b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y)) / sizes;
  return 1 - (1 - TURN) * Math.min(1, 1 - straight);
}

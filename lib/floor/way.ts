import { distance, fromLine, mix, type Hallway } from "./geometry";
import type { FloorExit, XY } from "./types";

// A way is a list of places someone walks to, one after another.

/** The way through a hallway. It's straight, unless it leads through a door to the stairs and around a corner. */
export function wayThrough({ from, to, a, b }: Hallway, exits: Pick<FloorExit, "id" | "corners">[]): XY[] {
  const cornersOf = (end: string) => exits.find(({ id }) => id === end)?.corners ?? [];
  return [a, ...[...cornersOf(from)].reverse(), ...cornersOf(to), b];
}

export const lengthOf = (way: XY[]) => way.slice(1).reduce((sum, p, i) => sum + distance(way[i], p), 0);

/** Where a way comes closest to a place. If it does so twice, it's the last time. */
export function closestOn(way: XY[], p: XY): { at: XY; along: number; away: number } {
  let best = { at: way[0], along: 0, away: distance(way[0], p) };
  let walked = 0;
  way.slice(1).forEach((b, i) => {
    const [a, size] = [way[i], distance(way[i], b)];
    const along = Math.min(size, Math.max(0, fromLine(p, { a, b }).along));
    const at = mix(a, b, size === 0 ? 0 : along / size);
    if (distance(at, p) <= best.away + 1e-6) best = { at, along: walked + along, away: distance(at, p) };
    walked += size;
  });
  return best;
}

/** The part of a way between two places on it, given by how far along they are. Backwards if the second one comes first. */
export function partOf(way: XY[], from: number, to: number): XY[] {
  if (to < from) return partOf(way, to, from).reverse();
  const walked = way.map((_, i) => lengthOf(way.slice(0, i + 1)));
  const at = (along: number) => {
    const i = Math.max(1, walked.findIndex((each) => each >= along));
    const size = walked[i] - walked[i - 1];
    return mix(way[i - 1], way[i], size === 0 ? 0 : (along - walked[i - 1]) / size);
  };
  return [at(from), ...way.filter((_, i) => walked[i] > from && walked[i] < to), at(to)];
}

import { distance, fromLine, type Hallway, mix } from "./geometry";
import type { Floor, Wave, XY } from "./types";
import { closestOn, lengthOf, partOf, wayThrough } from "./way";

const BESIDE = 5; // Floor units. A door is never further than this from the middle of its hallway.

/** Runs from you through every hallway at once. null without a dot. */
export function spreadWave({ start, entry, hallways, exits }: Floor): Wave | null {
  if (!start || !entry) return null;

  const through = (hallway: Hallway) => wayThrough(hallway, exits);
  const reached = new Map<string, number>();
  const done = new Set<string>();
  const reach = (id: string, at: number) => {
    if (at < (reached.get(id) ?? Infinity)) reached.set(id, at);
  };
  // You can be in the middle of a hallway, or where several meet.
  const room = distance(start, entry);
  const own = new Map(hallways.flatMap((hallway): [Hallway, number][] => {
    const { along, away } = closestOn(through(hallway), entry);
    return away < 1e-6 ? [[hallway, along]] : [];
  }));
  for (const [hallway, along] of own) {
    reach(hallway.from, room + along);
    reach(hallway.to, room + lengthOf(through(hallway)) - along);
  }
  const isExit = new Set(exits.filter(({ kind }) => kind === "exit").map(({ id }) => id));
  for (;;) {
    const next = [...reached].filter(([id]) => !done.has(id)).sort(([, p], [, q]) => p - q)[0];
    if (!next) break;
    const [id, at] = next;
    done.add(id);
    // An exit is where a walk ends, not something to walk through.
    if (isExit.has(id)) continue;
    for (const hallway of hallways) {
      if (hallway.from === id) reach(hallway.to, at + lengthOf(through(hallway)));
      if (hallway.to === id) reach(hallway.from, at + lengthOf(through(hallway)));
    }
  }

  const pieces: Wave["hallways"] = [];
  const add = (way: XY[], atA: number, atB: number) => {
    // Coming from both ends, the wave meets itself on the way.
    const length = lengthOf(way);
    const meets = Math.min(length, Math.max(0, (atB + length - atA) / 2));
    let done = 0;
    way.slice(1).forEach((b, i) => {
      const size = distance(way[i], b);
      const from = Math.min(size, Math.max(0, meets - done));
      const middle = mix(way[i], b, size === 0 ? 0 : from / size);
      if (from > 1e-6) pieces.push({ a: way[i], b: middle, atA: atA + done, atB: atA + done + from });
      if (size - from > 1e-6) pieces.push({ a: b, b: middle, atA: atB + length - done - size, atB: atB + length - done - from });
      done += size;
    });
  };
  for (const hallway of hallways) {
    const [atA, atB] = [reached.get(hallway.from), reached.get(hallway.to)];
    if (atA === undefined || atB === undefined) continue;
    const [way, along] = [through(hallway), own.get(hallway)];
    if (along === undefined) add(way, atA, atB);
    else {
      add(partOf(way, along, 0), room, atA);
      add(partOf(way, along, lengthOf(way)), room, atB);
    }
  }

  const toExit = exits.flatMap(({ id, place }): [string, number][] => {
    if (reached.get(id) === undefined) return [];
    const ways = hallways.filter(({ from, to }) => from === id || to === id).map((hallway) => {
      const [other, there] = hallway.from === id ? [hallway.to, through(hallway).reverse()] : [hallway.from, through(hallway)];
      const way = [...there.slice(0, -1), place];
      if (own.has(hallway)) return room + lengthOf(way) - closestOn(way, entry).along;
      return (reached.get(other) ?? Infinity) + lengthOf(way);
    });
    return [[id, Math.min(...ways)]];
  });
  return {
    reach: Math.max(0, ...pieces.map(({ atB }) => atB), ...toExit.map(([, at]) => at)),
    hallways: pieces,
    exits: Object.fromEntries(toExit),
    lost: exits.map(({ id }) => id).filter((id) => !reached.has(id)),
  };
}

/** When the wave passes a door or anything else beside a hallway. null if it never does. */
export function reachedAt({ hallways }: Wave, place: XY): number | null {
  let [nearest, at]: [number, number | null] = [BESIDE, null];
  for (const { a, b, atA } of hallways) {
    const along = Math.min(distance(a, b), Math.max(0, fromLine(place, { a, b }).along));
    const away = distance(place, mix(a, b, along / distance(a, b)));
    if (away < nearest) [nearest, at] = [away, atA + along];
  }
  return at;
}

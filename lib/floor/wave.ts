import { distance, fromLine, mix } from "./geometry";
import type { Floor, Wave, XY } from "./types";

const BESIDE = 5; // Floor units. A door is never further than this from the middle of its hallway.

/** Runs from you through every hallway at once. null without a dot. */
export function spreadWave({ start, entry, hallways, exits }: Floor): Wave | null {
  if (!start || !entry) return null;

  const places = new Map(hallways.flatMap(({ from, to, a, b }): [string, XY][] => [[from, a], [to, b]]));
  const reached = new Map<string, number>();
  const done = new Set<string>();
  const reach = (id: string, at: number) => {
    if (at < (reached.get(id) ?? Infinity)) reached.set(id, at);
  };
  // You can be in the middle of a hallway, or where several meet.
  const room = distance(start, entry);
  const own = hallways.filter(({ a, b }) => distance(a, entry) + distance(entry, b) - distance(a, b) < 1e-6);
  for (const { from, to } of own) {
    for (const id of [from, to]) reach(id, room + distance(entry, places.get(id)!));
  }
  const isExit = new Set(exits.filter(({ kind }) => kind === "exit").map(({ id }) => id));
  for (;;) {
    const next = [...reached].filter(([id]) => !done.has(id)).sort(([, p], [, q]) => p - q)[0];
    if (!next) break;
    const [id, at] = next;
    done.add(id);
    // An exit is where a walk ends, not something to walk through.
    if (isExit.has(id)) continue;
    for (const { from, to, a, b } of hallways) {
      if (from === id) reach(to, at + distance(a, b));
      if (to === id) reach(from, at + distance(a, b));
    }
  }

  const pieces: Wave["hallways"] = [];
  const add = (a: XY, atA: number, b: XY, atB: number) => {
    // Coming from both ends, the wave meets itself on the way.
    const length = distance(a, b);
    const share = length === 0 ? 1 : (atB + length - atA) / (2 * length);
    const middle = mix(a, b, Math.min(1, Math.max(0, share)));
    for (const [end, at] of [[a, atA], [b, atB]] as const) {
      const far = distance(end, middle);
      if (far > 1e-6) pieces.push({ a: end, b: middle, atA: at, atB: at + far });
    }
  };
  for (const hallway of hallways) {
    const [atA, atB] = [reached.get(hallway.from), reached.get(hallway.to)];
    if (atA === undefined || atB === undefined) continue;
    if (own.includes(hallway)) {
      add(entry, room, hallway.a, atA);
      add(entry, room, hallway.b, atB);
    } else add(hallway.a, atA, hallway.b, atB);
  }

  const toExit = exits.flatMap(({ id, at }): [string, number][] => {
    if (reached.get(id) === undefined) return [];
    const last = hallways.filter(({ from, to }) => from === id || to === id);
    const ways = last.map(({ from, a, b, ...hallway }) => {
      if (own.some((one) => one.from === from && one.to === hallway.to)) return room + distance(entry, at);
      const other = from === id ? { id: hallway.to, at: b } : { id: from, at: a };
      return (reached.get(other.id) ?? Infinity) + distance(other.at, at);
    });
    return [[id, Math.min(...ways)]];
  });
  return {
    reach: Math.max(0, ...pieces.map(({ atB }) => atB), ...toExit.map(([, at]) => at)),
    hallways: pieces,
    exits: Object.fromEntries(toExit),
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

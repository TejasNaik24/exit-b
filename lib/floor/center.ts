import type { Wall, XY } from "./types";

// Gemini sees about where a hallway is, and sometimes that's right on one of its walls. Between printed walls that
// looks wrong, so a straight hallway slides sideways to where it has room. This only changes the drawing, never a route.

const FURTHEST = 1; // Floor units.
const STEP = 0.05;
const ENOUGH = 0.45; // A line fits with this much room on each side.
const NEAR_END = 8; // The walls this close to the end of a hallway show where it ends.
const PLACES = 1; // Looks at the walls this often along a hallway.
const SHORTEST = 1; // Shorter walls don't say where a hallway is.
const PARALLEL = Math.tan((12 * Math.PI) / 180);
const [NARROWEST, WIDEST] = [1.2, 4]; // How far apart the two walls of a hallway are, in times of `room`.

type Places = ReadonlyMap<string, XY>;
type Pair = [from: string, to: string];
type Move = { by: number; room: number };
/** The walls on both sides of one place, as distances from the line. Infinite where there is none. */
type Between = [low: number, high: number];

/**
 * `places` are tidy already: a hallway that is level or upright is exactly so. `room` is half a hallway.
 * If a hallway leads through a door, `door` says where its middle is.
 */
export function center(places: Places, hallways: Pair[], walls: Wall[], room: number, door: (hallway: Pair) => XY | null = () => null): Map<string, XY> {
  const ys = slide("y", "x", places, hallways, walls, room, door);
  const xs = slide("x", "y", places, hallways, walls, room, door);
  return new Map([...places].map(([id, { x, y }]) => [id, { x: x + (xs.get(id) ?? 0), y: y + (ys.get(id) ?? 0) }]));
}

/** How far each place moves along one axis. */
function slide(axis: keyof XY, other: keyof XY, places: Places, hallways: Pair[], walls: Wall[], room: number, door: (hallway: Pair) => XY | null) {
  const straight = hallways.filter(([from, to]) => places.get(from)![axis] === places.get(to)![axis]);
  const moves = new Map<string, number>();
  const move = (ids: Iterable<string>, by: number) => [...ids].forEach((id) => moves.set(id, by));

  /** The walls on both sides, all along a hallway. With `end`, only close to that end of it. */
  const beside = ([from, to]: Pair, end?: string): Between[] => {
    const [p, q] = [places.get(from)!, places.get(to)!].sort((one, two) => one[other] - two[other]);
    const at = end === undefined ? null : places.get(end)![other];
    const [start, stop] = at === null ? [p[other], q[other]] : [Math.max(p[other], at - NEAR_END), Math.min(q[other], at + NEAR_END)];
    const count = Math.floor((stop - start) / PLACES);
    return Array.from({ length: count }, (_, i) => wallsAt(walls, p[axis], start + (i + 0.5) * PLACES, room, axis, other));
  };

  for (const [first] of straight) {
    if (moves.has(first)) continue;
    // Hallways in one line move together, so they stay straight.
    const line = joinedTo(first, straight);
    const own = straight.filter(([from]) => line.has(from));
    const between = own.flatMap((pair) => beside(pair));
    // A way through a door goes through its middle, even if there's more room on one side of it.
    const [through] = own.flatMap((pair) => door(pair) ?? []);
    const toMiddle = through ? through[axis] - places.get(first)![axis] : Infinity;
    if (Math.abs(toMiddle) <= FURTHEST && roomAfter(toMiddle, between, room) >= ENOUGH) {
      move(line, toMiddle);
      continue;
    }
    const whole = mostRoom(between, room);
    move(line, whole.by);
    if (whole.room >= ENOUGH) continue;

    // No straight line fits, because the hallway has a small step. So one of them leans, and the rest stays straight.
    let best = whole.room;
    for (const leaning of own) {
      const rest = own.filter((pair) => pair !== leaning);
      const sides = leaning.map((end) => joinedTo(end, rest));
      if (sides[0].has(leaning[1])) continue;
      const fits = sides.map((side, i) => {
        return mostRoom([...rest.filter(([from]) => side.has(from)).flatMap((pair) => beside(pair)), ...beside(leaning, leaning[i])], room);
      });
      const least = Math.min(...fits.map((fit) => fit.room));
      if (least <= best + 1e-9) continue;
      best = least;
      sides.forEach((side, i) => move(side, fits[i].by));
    }
  }
  return moves;
}

/** Everything that hangs together with a place. */
function joinedTo(id: string, hallways: Pair[]): Set<string> {
  const found = new Set([id]);
  for (const one of found) for (const [from, to] of hallways) if (from === one || to === one) found.add(from).add(to);
  return found;
}

/** Between which two walls a line runs at one place. */
function wallsAt(walls: Wall[], line: number, place: number, room: number, axis: keyof XY, other: keyof XY): Between {
  const offsets = walls.flatMap(({ a, b }) => {
    const [p, q] = a[other] < b[other] ? [a, b] : [b, a];
    const lean = (q[axis] - p[axis]) / (q[other] - p[other]);
    const isBeside = place >= p[other] && place <= q[other] && q[other] - p[other] >= SHORTEST && Math.abs(lean) <= PARALLEL;
    return isBeside ? [p[axis] + lean * (place - p[other]) - line] : [];
  }).sort((p, q) => p - q);

  const hallways = offsets.slice(1).map((high, i): Between => [offsets[i], high]).filter(([low, high]) => high - low >= NARROWEST * room && high - low <= WIDEST * room);
  const away = ([low, high]: Between) => Math.abs(low + high) / 2;
  const own = hallways.sort((p, q) => away(p) - away(q))[0];
  if (own && away(own) <= FURTHEST + room) return own;
  const nearest = [...offsets].sort((p, q) => Math.abs(p) - Math.abs(q))[0] ?? Infinity;
  return nearest <= 0 ? [nearest, Infinity] : [-Infinity, nearest];
}

/** How far away the walls are after this move, on the side where they are closest. More than `room` doesn't count. */
const roomAfter = (by: number, between: Between[], room: number) => Math.min(room, ...between.map(([low, high]) => Math.min(by - low, high - by)));

/** The smallest move after which the walls are `room` away on both sides, or as far as it gets. */
function mostRoom(between: Between[], room: number): Move {
  let best: Move = { by: 0, room: roomAfter(0, between, room) };
  for (let by = STEP; by <= FURTHEST + 1e-9; by += STEP) {
    for (const one of [by, -by]) {
      const after = roomAfter(one, between, room);
      if (after > best.room + 1e-9) best = { by: one, room: after };
    }
  }
  return best;
}

import type { XY, XYZ } from "../floor/types";

// Lines and bars on the straightened map, in its pixels.

/** A straight dark bar. Its walls are drawn along its middle. */
export type Bar = {
  /** Its middle. */
  x: number;
  y: number;
  length: number;
  thickness: number;
  /** In radians. 0 is level. */
  angle: number;
  /** How dark it is in red, green and blue. */
  ink: XYZ;
  /** A side of the box around a symbol. It isn't a wall, but it holds the walls around it together. */
  isBox?: boolean;
  /** A short wall between two doors. It looks like an icon, but it isn't one. */
  isBetweenDoors?: boolean;
};

/** Where a bar is. */
type Place = Pick<Bar, "x" | "y" | "length" | "angle">;

/** A hallway of the reading. */
export type Hallway = {
  from: XY;
  to: XY;
  length: number;
  angle: number;
  /** Whether it leads to an exit, stairs or an elevator at its start and its end. */
  leadsOut: [boolean, boolean];
};

export const DEGREES = Math.PI / 180;

/** Degrees between two lines. They have no front or back, so it's never more than 90. */
export function degreesApart(one: number, other: number): number {
  const degrees = ((((one - other) / DEGREES) % 180) + 180) % 180;
  return Math.min(degrees, 180 - degrees);
}

/** The place on a bar this far from its middle. */
export const pointOn = ({ x, y, angle }: Place, along: number): XY => ({
  x: x + along * Math.cos(angle),
  y: y + along * Math.sin(angle),
});

/** The part of a bar between two places, counted from its middle. */
export const partOf = <T extends Place>(bar: T, from: number, to: number): T => ({
  ...bar,
  ...pointOn(bar, (from + to) / 2),
  length: to - from,
});

export const endsOf = (bar: Place): { a: XY; b: XY } => ({ a: pointOn(bar, -bar.length / 2), b: pointOn(bar, bar.length / 2) });

/** A place as seen from a bar: how far along it, and how far to its side. Counted from the bar's middle. */
export function seenFrom({ x, y, angle }: Place, p: XY): { along: number; beside: number } {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { along: (p.x - x) * cos + (p.y - y) * sin, beside: (p.y - y) * cos - (p.x - x) * sin };
}

/** Where a second bar lies along the first, if it runs the same way, and how much of it runs beside the first. */
export function compare(bar: Place, other: Place) {
  const { along, beside } = seenFrom(bar, other);
  const [from, to] = [along - other.length / 2, along + other.length / 2];
  const overlap = Math.min(bar.length / 2, to) - Math.max(-bar.length / 2, from);
  return { from, to, beside: Math.abs(beside), degrees: degreesApart(bar.angle, other.angle), overlap };
}

/** How far a place is from a line between two others. */
export function distanceToLine(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const lengthSquared = dx * dx + dy * dy;
  const along = lengthSquared === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared;
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export const distanceToHallways = (p: XY, hallways: Hallway[]): number =>
  hallways.reduce((least, { from, to }) => Math.min(least, distanceToLine(p, from, to)), Infinity);

/** Do two bars touch, or come closer than `gap`? */
export function touches(one: Bar, other: Bar, gap: number): boolean {
  const reach = gap + (one.thickness + other.thickness) / 2;
  const [{ a, b }, { a: c, b: d }] = [endsOf(one), endsOf(other)];
  const side = (p: XY, q: XY, r: XY) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const crosses = side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  return crosses || [distanceToLine(a, c, d), distanceToLine(b, c, d), distanceToLine(c, a, b), distanceToLine(d, a, b)].some((d) => d <= reach);
}

/** Puts things that are linked, also through others, into the same group. */
export function groupLinked<T>(items: T[], isLinked: (one: T, other: T) => boolean): T[][] {
  const left = new Set(items);
  const groups: T[][] = [];
  for (const first of items) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (const one of group) {
      for (const other of left) {
        if (!isLinked(one, other)) continue;
        left.delete(other);
        group.push(other);
      }
    }
    groups.push(group);
  }
  return groups;
}

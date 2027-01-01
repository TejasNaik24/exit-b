import { distance, fromLine, type Box, type Hallway } from "./geometry";
import type { FloorDoor, Wall, XY } from "./types";

// Gemini says roughly where a door is. The printed wall has a gap exactly where it is. So every door goes
// to a gap near it, in the same order. Where there is no gap, the wall gets a new one.

// Floor units.
const FURTHEST_GAP = 8; // Less far leaves more doors in the wrong place, because Gemini is often off by as much for a whole row.
const GAP = { narrowest: 0.5, widest: 4 };
const DOOR = { narrowest: 0.7, widest: 1.6 };
const SAME_ROW = 0.6; // Pieces of one wall line up this well.
const WALL_DEPTH = 0.6; // Cuts go this deep to both sides, so they get through a double wall.
const PARALLEL = Math.tan((12 * Math.PI) / 180);

/** A place beside a hallway. It can move along when the hallway is tidied. */
export type Spot = {
  hallway: number;
  /** 0 at its beginning, 1 at its end. */
  share: number;
  /** Units beyond the beginning (negative) or the end. 0 if it is beside the hallway. */
  past: number;
  /** Units to the right of the middle. Negative is left. */
  right: number;
};

/** The closest spot on one of the hallways. */
export function spotAt(p: XY, hallways: Hallway[], isAllowed: (hallway: Hallway) => boolean = () => true): Spot & { away: number } {
  const spots = hallways.flatMap((hallway, index) => {
    if (!isAllowed(hallway)) return [];
    const length = distance(hallway.a, hallway.b);
    const { along, right } = fromLine(p, hallway);
    const clamped = Math.min(length, Math.max(0, along));
    const past = along - clamped;
    return [{ hallway: index, share: length === 0 ? 0 : clamped / length, past, right, away: Math.hypot(past, right) }];
  });
  return spots.reduce((closest, spot) => (spot.away < closest.away ? spot : closest));
}

export function pointAt({ hallway, share, past, right }: Spot, hallways: Hallway[]): XY {
  const { a, b } = hallways[hallway];
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return {
    x: a.x + (b.x - a.x) * share + past * cos - right * sin,
    y: a.y + (b.y - a.y) * share + past * sin + right * cos,
  };
}

/** The part of a wall to take out. `out` is the direction someone walks through. */
export const opening = (at: XY, out: number, width: number): Box => ({
  at,
  angle: out + Math.PI / 2,
  from: -width / 2,
  to: width / 2,
  left: WALL_DEPTH,
  right: WALL_DEPTH,
});

/** Puts every door into the wall beside its hallway, or past its end. */
export function placeDoors(spots: Spot[], hallways: Hallway[], walls: Wall[], halfWidth: number): FloorDoor[] {
  const usual = Math.min(DOOR.widest, Math.max(DOOR.narrowest, 0.9 * halfWidth));
  /** Past the end of its hallway, but there's no wall it could be in. So it's beside a corner. */
  const isInAir = new Set<Spot>();
  const doors = spots.map((spot): FloorDoor => {
    const { a, b } = hallways[spot.hallway];
    const forward = Math.atan2(b.y - a.y, b.x - a.x);
    const isPastEnd = Math.abs(spot.past) > Math.abs(spot.right);
    const out = isPastEnd ? (spot.past > 0 ? forward : forward + Math.PI) : forward + (Math.sign(spot.right) || 1) * (Math.PI / 2);
    const isFar = Math.hypot(spot.past, spot.right) > Math.max(2.5 * halfWidth, 4);
    const from = pointAt({ ...spot, past: 0, right: isPastEnd ? spot.right : 0 }, hallways);
    const wall = firstWall(from, out, walls, 2.5 * halfWidth);
    if (isPastEnd && !wall) isInAir.add(spot);
    const at = isFar ? pointAt(spot, hallways) : (wall ?? ahead(from, out, halfWidth));
    return { at, angle: out + Math.PI / 2, width: usual, isPrinted: false };
  });

  hallways.forEach((hallway, index) => {
    const length = distance(hallway.a, hallway.b);
    for (const side of [-1, 1] as const) {
      const own = spots
        .map((spot, door) => ({ spot, door, along: spot.share * length + spot.past }))
        .filter(({ spot }) => spot.hallway === index && (Math.abs(spot.past) <= Math.abs(spot.right) || isInAir.has(spot)) && (Math.sign(spot.right) || 1) === side)
        .filter(({ spot }) => Math.abs(spot.right) <= Math.max(2.5 * halfWidth, 4))
        .sort((p, q) => p.along - q.along);
      if (own.length === 0) continue;
      const gaps = gapsBeside(hallway, side, walls, halfWidth, hallways);
      match(own.map(({ along }) => along), gaps).forEach((gap, i) => {
        if (!gap) return;
        const along = inside(gap, own[i].along);
        const at = pointAt({ hallway: index, share: along / length, past: 0, right: side * gap.out }, hallways);
        const angle = Math.atan2(hallway.b.y - hallway.a.y, hallway.b.x - hallway.a.x) + (side * Math.PI) / 2 + Math.PI / 2;
        doors[own[i].door] = { at, angle, width: Math.min(DOOR.widest * 1.5, gap.to - gap.from), isPrinted: true };
      });
    }
  });
  return doors;
}

type Gap = { from: number; to: number; out: number };

/** Where a door stands in a gap: in the middle, or in a wide one as close as possible to where Gemini saw it. */
const inside = ({ from, to }: Gap, along: number) => {
  const jamb = Math.min((to - from) / 2, DOOR.widest / 2);
  return Math.min(to - jamb, Math.max(from + jamb, along));
};

/** The gaps in the wall on one side of a hallway. Side hallways don't count. */
function gapsBeside(hallway: Hallway, side: -1 | 1, walls: Wall[], halfWidth: number, hallways: Hallway[]): Gap[] {
  const length = distance(hallway.a, hallway.b);
  const lines = walls.map(({ a, b }) => {
    const [p, q] = [fromLine(a, hallway), fromLine(b, hallway)].sort((one, two) => one.along - two.along);
    return { p: { along: p.along, out: side * p.right }, q: { along: q.along, out: side * q.right } };
  });
  const beside = lines.filter(({ p, q }) => {
    const out = (p.out + q.out) / 2;
    const isParallel = Math.abs(q.out - p.out) <= PARALLEL * (q.along - p.along);
    return isParallel && out > 0.4 * halfWidth && out < 2.2 * halfWidth && q.along > 0 && p.along < length;
  });
  if (beside.length === 0) return [];
  const row = middleOf(beside.map(({ p, q }) => ({ value: (p.out + q.out) / 2, weight: q.along - p.along })));
  const pieces = lines
    .flatMap(({ p, q }) => {
      if (Math.abs(p.out - row) <= SAME_ROW && Math.abs(q.out - row) <= SAME_ROW) return [{ from: p.along, to: q.along }];
      // A wall between two rooms ends here, and may be all there is between their doors.
      const [near, far] = p.out < q.out ? [p, q] : [q, p];
      if (near.out > row + SAME_ROW || far.out < row) return [];
      const share = Math.min(1, Math.max(0, (row - near.out) / (far.out - near.out)));
      const along = near.along + (far.along - near.along) * share;
      return [{ from: along, to: along }];
    })
    .sort((p, q) => p.from - q.from);

  const gaps: Gap[] = [];
  let end = pieces[0].to;
  for (const { from, to } of pieces) {
    const width = from - end;
    if (width >= GAP.narrowest && width <= GAP.widest) gaps.push({ from: end, to: from, out: row });
    end = Math.max(end, to);
  }
  return gaps.filter(({ from, to }) => {
    return !hallways.some((other) => {
      if (other === hallway) return false;
      const [p, q] = [fromLine(other.a, hallway), fromLine(other.b, hallway)];
      const [o, r] = [side * p.right, side * q.right];
      if (Math.min(o, r) > row || Math.max(o, r) < row) return false;
      const along = p.along + ((q.along - p.along) * (row - o)) / (r - o);
      return along > from - 0.5 && along < to + 0.5;
    });
  });
}

/** Gives each door the gap that keeps all of them in order and moves them least. null if there is none close by. */
function match(doors: number[], gaps: Gap[]): (Gap | null)[] {
  type Best = { cost: number; gaps: (Gap | null)[] };
  let row: Best[] = Array.from({ length: gaps.length + 1 }, () => ({ cost: 0, gaps: [] }));
  for (const along of doors) {
    const next: Best[] = [{ cost: row[0].cost + FURTHEST_GAP, gaps: [...row[0].gaps, null] }];
    gaps.forEach((gap, i) => {
      const moved = Math.abs(inside(gap, along) - along);
      const options = [next[i], { cost: row[i + 1].cost + FURTHEST_GAP, gaps: [...row[i + 1].gaps, null] }];
      if (moved <= FURTHEST_GAP) options.push({ cost: row[i].cost + moved, gaps: [...row[i].gaps, gap] });
      next.push(options.reduce((best, option) => (option.cost < best.cost ? option : best)));
    });
    row = next;
  }
  return row[gaps.length].gaps;
}

/** The value with half of the weight on each side. */
function middleOf(values: { value: number; weight: number }[]) {
  const sorted = [...values].sort((p, q) => p.value - q.value);
  const half = sorted.reduce((sum, { weight }) => sum + weight, 0) / 2;
  let passed = 0;
  return sorted.find(({ weight }) => (passed += weight) >= half)!.value;
}

const ahead = ({ x, y }: XY, direction: number, far: number): XY => ({ x: x + Math.cos(direction) * far, y: y + Math.sin(direction) * far });

/** Where someone walking from `p` runs into the first wall, or null within `far`. */
export function firstWall(p: XY, direction: number, walls: Wall[], far: number, near = 0.3): XY | null {
  const hits = walls.flatMap((wall) => crossing(p, direction, wall)).filter((at) => at >= near && at <= far);
  return hits.length > 0 ? ahead(p, direction, Math.min(...hits)) : null;
}

/** How far ahead of `p` a wall crosses its way. Nothing if it doesn't. */
export function crossing(p: XY, direction: number, { a, b }: Wall): number[] {
  const way = { a: p, b: ahead(p, direction, 1) };
  const [one, two] = [fromLine(a, way), fromLine(b, way)];
  if (one.right * two.right > 0 || one.right === two.right) return [];
  return [one.along + ((two.along - one.along) * one.right) / (one.right - two.right)];
}

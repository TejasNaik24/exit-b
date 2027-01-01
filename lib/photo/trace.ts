import type { XY, XYZ } from "../floor/types";
import { compare, degreesApart, DEGREES, distanceToHallways, groupLinked, partOf, pointOn, seenFrom, touches, type Bar, type Hallway } from "./geometry";
import { percentile } from "./pixels";

// Turns the straight dark bars of a map into its walls. All sizes are pixels of the straightened map, 10 for each
// floor unit, so 1000 along its longer side.

const SAME_LINE = 6; // Degrees.
const SIDE_BY_SIDE = 5; // Degrees.

// The printed route has its own color. Ink of one color has the same mix of red, green and blue wherever it is.
const SAME_INK = 12; // Degrees between two mixes.
const FAINT = 0.05;

// Icons come out as short thick bars.
const BLOCK_THICKNESS = 6;
const BLOCK_SHAPE = 2.5; // Times as long as thick.

// Stairs and hatching are at least four short lines beside each other.
const HATCH_LINES = 4;
const HATCH_LENGTH = 120;
const HATCH_GAP = [2, 18];

const PIECES_GAP = 5; // Narrower than any door.

// Some signs draw a thick wall as its two sides.
const DOUBLE_GAP = 9;
const WIDEST_WALL = 16;
const BESIDE_DOUBLE = 12; // With a third line this close, it's stairs and not a wall.

// Nothing printed close to the middle of a hallway is a wall. In a narrow hallway the walls are close, too.
const MIDDLE_OF_HALLWAY = 0.45; // Times half a hallway.
const LEAST_MIDDLE = 4;
const SHORTEST_PIECE = 8;

// The line around the whole page.
const FRAME_STRETCH = 330; // Without any other wall touching it.
const FRAME_AWAY = 200; // From every hallway, somewhere along that stretch.
const TOUCHING = 12;

const SLANTED = 12; // Degrees.

// Walls of the building hold together, and some of them stand at a hallway. A legend doesn't.
const ISLAND_GAP = 8;
const NEAR_HALLWAY = 50;
const SMALLEST_BUILDING = 120; // All its walls together.

/** The printed lines of the building, before the hallways are cleared. */
export function findLines(bars: Bar[], hallways: Hallway[]): Bar[] {
  const ink = bars.filter((bar) => !bar.isBox && !isBlock(bar));
  const walls = dropHatching(dropColored(ink, bars), hallways);
  return [...joinPieces(joinDoubles(joinPieces(walls), hallways)), ...bars.filter(({ isBox }) => isBox)];
}

/** The walls that stand on the floor: without the legend, the page's frame, symbols and anything in the hallways. */
export function findWalls(lines: Bar[], hallways: Hallway[], halfWidth: number): Bar[] {
  const clearance = Math.max(LEAST_MIDDLE, MIDDLE_OF_HALLWAY * halfWidth);
  const building = keepBuilding(dropFrame(clearHallways(lines, hallways, clearance), hallways), hallways);
  return building.filter(({ isBox }) => !isBox);
}

/** Lines of another color than most of the ink, such as the printed route. */
function dropColored(bars: Bar[], all: Bar[]): Bar[] {
  const amount = ({ ink }: Bar) => Math.hypot(...ink);
  const clear = all.filter((bar) => amount(bar) >= FAINT);
  // Long bars say more about the ink than short ones.
  const usual = [0, 1, 2].map((c) => {
    const mixes = clear.flatMap((bar) => Array<number>(Math.max(1, Math.round(bar.length / 20))).fill(bar.ink[c] / amount(bar)));
    return percentile(mixes, 0.5);
  }) as XYZ;
  return bars.filter((bar) => amount(bar) < FAINT || angleBetween(bar.ink, usual) <= SAME_INK);
}

function angleBetween(p: XYZ, q: XYZ): number {
  const cos = (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / (Math.hypot(...p) * Math.hypot(...q));
  return Math.acos(Math.min(1, cos)) / DEGREES;
}

const isBlock = ({ length, thickness, isBetweenDoors }: Bar) => !isBetweenDoors && length < BLOCK_SHAPE * thickness && thickness > BLOCK_THICKNESS;

function dropHatching(bars: Bar[], hallways: Hallway[]): Bar[] {
  const [least, most] = HATCH_GAP;
  const areHatching = (one: Bar, other: Bar) => {
    const { beside, degrees, overlap } = compare(one, other);
    return (
      Math.max(one.length, other.length) <= HATCH_LENGTH &&
      degrees <= SIDE_BY_SIDE &&
      beside >= least &&
      beside <= most &&
      overlap >= 0.7 * Math.max(one.length, other.length) &&
      !isHallwayBetween(one, other, hallways)
    );
  };
  const hatching = groupLinked(bars, areHatching).filter((group) => group.length >= HATCH_LINES).flat();
  return bars.filter((bar) => !hatching.includes(bar));
}

/** Is the middle of a hallway between two bars that run side by side? */
function isHallwayBetween(one: Bar, other: Bar, hallways: Hallway[]): boolean {
  const { from, to, beside } = compare(one, other);
  const [start, end] = [Math.max(-one.length / 2, from), Math.min(one.length / 2, to)];
  const half = seenFrom(one, other).beside / 2;
  return [0.2, 0.5, 0.8].some((share) => {
    const on = pointOn(one, start + (end - start) * share);
    const between = { x: on.x - half * Math.sin(one.angle), y: on.y + half * Math.cos(one.angle) };
    return distanceToHallways(between, hallways) <= 0.45 * beside;
  });
}

/** Joins pieces of one wall that lie on the same line, unless there is a door between them. */
function joinPieces(bars: Bar[]): Bar[] {
  const joined: Bar[] = [];
  for (const bar of [...bars].sort((p, q) => q.length - p.length)) {
    let whole = bar;
    for (;;) {
      const piece = joined.find((other) => isSameLine(whole, other));
      if (!piece) break;
      joined.splice(joined.indexOf(piece), 1);
      whole = whole.length > piece.length ? join(whole, piece) : join(piece, whole);
    }
    joined.push(whole);
  }
  return joined;
}

function isSameLine(one: Bar, other: Bar): boolean {
  const { beside, degrees, overlap } = compare(one, other);
  return degrees <= SAME_LINE && beside <= Math.max(2, 0.3 * (one.thickness + other.thickness)) && overlap >= -PIECES_GAP;
}

function join(long: Bar, short: Bar): Bar {
  const { from, to } = compare(long, short);
  const thickness = (long.thickness * long.length + short.thickness * short.length) / (long.length + short.length);
  return { ...partOf(long, Math.min(-long.length / 2, from), Math.max(long.length / 2, to)), thickness };
}

/** One wall instead of the two lines of its sides. Never across a hallway, and never in stairs. */
function joinDoubles(bars: Bar[], hallways: Hallway[]): Bar[] {
  const byLength = [...bars].sort((p, q) => q.length - p.length);
  const left = new Set(byLength);
  const isClose = (one: Bar, other: Bar, gap: number) => {
    const { beside, degrees } = compare(one, other);
    return degrees <= SIDE_BY_SIDE && beside <= gap + (one.thickness + other.thickness) / 2;
  };
  const hasThird = (bar: Bar, other: Bar) =>
    [...left].some((third) => {
      if (third === bar || third === other || !isClose(bar, third, BESIDE_DOUBLE)) return false;
      const { beside, overlap } = compare(bar, third);
      const isLong = third.length >= 0.4 * Math.min(bar.length, other.length);
      return beside >= 2 && isLong && overlap >= 0.5 * Math.min(bar.length, third.length);
    });

  return byLength.flatMap((first) => {
    if (!left.has(first)) return [];
    let wall = first;
    for (const other of byLength) {
      if (other === first || !left.has(other) || other.length > wall.length) continue;
      const { from, to, beside, overlap } = compare(wall, other);
      if (!isClose(wall, other, DOUBLE_GAP) || overlap < 0.6 * other.length) continue;
      const isWide = beside > 3;
      if (isWide && isHallwayBetween(wall, other, hallways)) continue;
      const isHalf = other.length >= 0.5 * wall.length;
      if (isWide && isHalf && (hasThird(first, other) || hasThird(other, first))) continue;
      left.delete(other);
      const whole = partOf(wall, Math.min(-wall.length / 2, from), Math.max(wall.length / 2, to));
      if (isHalf) {
        const aside = seenFrom(wall, other).beside / 2;
        const thickness = Math.min(WIDEST_WALL, beside + (wall.thickness + other.thickness) / 2);
        wall = { ...whole, x: whole.x - aside * Math.sin(wall.angle), y: whole.y + aside * Math.cos(wall.angle), thickness: Math.max(wall.thickness, thickness) };
      } else if (whole.length > wall.length + 3) wall = whole;
    }
    return [wall];
  });
}

/** What is left of the bars when nothing may be closer to the middle of a hallway than `clearance`. */
function clearHallways(bars: Bar[], hallways: Hallway[], clearance: number): Bar[] {
  const clear = hallways.filter((hallway) => !cutsCorner(hallway));
  return bars.flatMap((bar) => keepWhere(bar, (p) => distanceToHallways(p, clear) >= clearance));
}

/** Gemini's way to the stairs often turns before their door and runs over its wall, because walls are level or upright here. */
const cutsCorner = ({ angle, leadsOut }: Hallway) =>
  leadsOut.some(Boolean) && Math.min(degreesApart(angle, 0), degreesApart(angle, Math.PI / 2)) > SLANTED;

/** The parts of a bar where `isKept` is true. */
function keepWhere(bar: Bar, isKept: (p: XY) => boolean): Bar[] {
  const parts: Bar[] = [];
  let from: number | null = null;
  const steps = Math.ceil(bar.length);
  for (let i = 0; i <= steps + 1; i++) {
    const along = -bar.length / 2 + (bar.length * i) / steps;
    const isOn = i <= steps && isKept(pointOn(bar, along));
    if (isOn && from === null) from = along;
    if (isOn || from === null) continue;
    const to = along - bar.length / steps;
    if (to - from >= SHORTEST_PIECE) parts.push(partOf(bar, from, to));
    from = null;
  }
  return parts;
}

/** Cuts away the long stretches of a line around the page, where nothing touches it far from every hallway. */
function dropFrame(bars: Bar[], hallways: Hallway[]): Bar[] {
  return bars.flatMap((bar) => {
    if (bar.length < FRAME_STRETCH) return [bar];
    const [start, end] = [-bar.length / 2, bar.length / 2];
    const stops = [start, ...contacts(bar, bars), end].sort((p, q) => p - q);
    const kept: [number, number][] = [];
    for (let i = 1; i < stops.length; i++) {
      const [from, to] = [stops[i - 1], stops[i]];
      if (to - from >= FRAME_STRETCH && isFarSomewhere(bar, from, to, hallways)) continue;
      const last = kept[kept.length - 1];
      if (last && last[1] === from) last[1] = to;
      else kept.push([from, to]);
    }
    return kept.filter(([from, to]) => to - from >= 2 * SHORTEST_PIECE).map(([from, to]) => partOf(bar, from, to));
  });
}

function isFarSomewhere(bar: Bar, from: number, to: number, hallways: Hallway[]): boolean {
  for (let along = from; along <= to; along += 6) if (distanceToHallways(pointOn(bar, along), hallways) >= FRAME_AWAY) return true;
  return false;
}

/** Where other walls touch or cross a bar, along it. */
function contacts(bar: Bar, others: Bar[]): number[] {
  const half = bar.length / 2;
  return others.flatMap((other) => {
    if (other === bar || degreesApart(bar.angle, other.angle) < 30) return [];
    const [p, q] = [-other.length / 2, other.length / 2].map((end) => seenFrom(bar, pointOn(other, end)));
    const reach = TOUCHING + bar.thickness / 2;
    const found = [p, q].filter(({ along, beside }) => Math.abs(beside) <= reach && Math.abs(along) <= half + TOUCHING).map(({ along }) => along);
    if (p.beside * q.beside < 0) found.push(p.along + ((q.along - p.along) * p.beside) / (p.beside - q.beside));
    return found.map((along) => Math.min(half, Math.max(-half, along)));
  });
}

/** Walls that hold together and touch a hallway somewhere. */
function keepBuilding(bars: Bar[], hallways: Hallway[]): Bar[] {
  const isNear = (bar: Bar) => {
    for (let along = -bar.length / 2; along <= bar.length / 2; along += 4) if (distanceToHallways(pointOn(bar, along), hallways) <= NEAR_HALLWAY) return true;
    return false;
  };
  return groupLinked(bars, (one, other) => touches(one, other, ISLAND_GAP))
    .filter((group) => group.reduce((sum, { length }) => sum + length, 0) >= SMALLEST_BUILDING && group.some(isNear))
    .flat();
}

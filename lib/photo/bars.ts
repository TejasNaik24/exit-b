import type { XY, XYZ } from "../floor/types";
import { compare, DEGREES, degreesApart, distanceToLine, endsOf, partOf, seenFrom, type Bar, type Hallway } from "./geometry";
import { paperTiles, spreadTiles } from "./paper";
import { brightest, connect, darkest, percentile, soften, type Layer, type Pixels } from "./pixels";

// Finds the straight dark bars in a picture: long runs of dark pixels in the main directions of the drawing.
// Letters, icons and curves don't have such runs. All sizes are pixels of a map that is 1000 pixels long.

const PAPER_TILE = 25;
const WIDEST_LINE = 24; // A dark area wider than this isn't a line.
const SHORTEST_RUN = 25;
const SHORTEST_BAR = 20;
const WIDEST_BREAK = 2; // In a run, where the print is thin.
const SOLID = 0.9; // Share of a run that has to be dark.
const SMALLEST_GROUP = 12; // Pixels that touch each other.
const THINNEST = 0.6;
const HALF_OF_A_BAR = 1.75; // Times the usual distance of its pixels from its middle line.

// A short wall between two doors. On its own it could be a letter or a symbol, so it has to stand in line between two
// longer walls, and the wall between two rooms has to end there.
const SHORTEST_BETWEEN = 10;
const NARROWEST_DOOR = 8;
const TWO_DOORS = 80; // The longest way from one longer wall to the other.
const SAME_LINE = 3;

// How dark a line has to be: a share of the clearest lines on this sign, but darker than the grain of the photo,
// and never darker than a faint wall on a sign with strong ones.
const SHARE_OF_LINES = 0.35;
const TIMES_THE_GRAIN = 3;
const [LEAST_DARK, MOST_DARK] = [0.1, 0.3];
const COLORED = 0.5; // Ink is as dark in red as in blue. A red line stays bright in red.

// Lines around a small symbol in color are its box and not a room.
const SYMBOL = [8, 30]; // Its longer side.
const MOST_ROOM = 2; // The side of the box, in times of the symbol's.
const BOX_SIDES = 3; // Or all four. One of them can be a part of a longer wall.
const AT_THE_BOX = 5; // Where a wall ends at a box, and goes on behind it.

const MOST_DIRECTIONS = 3; // Pairs at a right angle. A wing that stands at an angle has its own.
const SAME_DIRECTION = 6; // Degrees.

export function findBars(picture: Pixels, isLightOnDark: boolean, hallways: Hallway[]): Bar[] {
  const channels = evenOut(picture, isLightOnDark);
  const isColored = findColored(channels);
  const dark = measureDarkness(channels, isColored, picture);
  const limit = findLimit(dark);
  const pairs = findDirections(dark, limit, hallways);
  const runs = pairs.map((pair) => pair.map((angle) => measureRuns(dark, limit, angle)));
  const bars = pairs.flatMap((pair, p) => {
    const isMine = longestHere(runs, p);
    return pair.flatMap((angle, a) =>
      groupPixels(runs[p][a], isMine, picture).flatMap((group) => fitBars(group, picture.width, angle)),
    );
  });
  const long = bars.filter(({ length }) => length >= SHORTEST_BAR);
  const all = [...long, ...findBetweenDoors(long, dark, limit)].map((bar) => ({ ...bar, ink: inkOf(bar, channels, picture) }));
  return markBoxes(all, isColored, picture);
}

/** Red, green and blue, each as a share of the paper around it. */
function evenOut(picture: Pixels, isLightOnDark: boolean): Float32Array[] {
  const { width, height, data } = picture;
  return [0, 1, 2].map((channel) => {
    const value = (i: number) => (isLightOnDark ? 255 - data[i + channel] : data[i + channel]);
    const even = spreadTiles(paperTiles(picture, PAPER_TILE, value), width, height);
    for (let i = 0; i < even.length; i++) even[i] = value(i * 4) / even[i];
    return even;
  });
}

/** 1 where the print has a color, such as in the route and in symbols. */
function findColored([red, green, blue]: Float32Array[]): Uint8Array {
  const isColored = new Uint8Array(red.length);
  for (let i = 0; i < red.length; i++) {
    const most = Math.max(red[i], green[i], blue[i]);
    const least = Math.min(red[i], green[i], blue[i]);
    if (least < 0.97 && (Math.min(1, most) - least) / (1 - least) > COLORED) isColored[i] = 1;
  }
  return isColored;
}

/** How much darker than the paper beside it each pixel is, from 0 to 1. Color and wide dark areas count as paper. */
function measureDarkness([red, green, blue]: Float32Array[], isColored: Uint8Array, { width, height }: Pixels): Layer {
  const bright: Layer = { width, height, values: red.map((value, i) => Math.min(1.15, Math.max(value, green[i], blue[i]))) };
  const soft = soften(bright);
  const dark = darkest(brightest(soft, WIDEST_LINE / 2), WIDEST_LINE / 2); // Without its lines.
  for (let i = 0; i < red.length; i++) {
    dark.values[i] = isColored[i] ? 0 : Math.max(0, 1 - soft.values[i] / dark.values[i]);
  }
  return dark;
}

function findLimit(dark: Layer): number {
  const grain = percentile(dark.values.filter((_, i) => i % 7 === 0), 0.5);
  const limit = Math.max(LEAST_DARK, SHARE_OF_LINES * clearestLines(dark), TIMES_THE_GRAIN * grain);
  return Math.min(MOST_DARK, limit);
}

/** How dark the clearest tenth of all lines is: pixels that stay darker than their neighbors along a run. */
function clearestLines({ width, height, values }: Layer): number {
  const along = (step: number, count: number, lines: number, next: number) => {
    const average = new Float32Array(values.length);
    for (let line = 0; line < lines; line++) {
      for (let i = 0, sum = 0; i < count; i++) {
        sum += values[line * next + i * step];
        if (i >= SHORTEST_RUN) sum -= values[line * next + (i - SHORTEST_RUN) * step];
        if (i >= SHORTEST_RUN - 1) average[line * next + (i - (SHORTEST_RUN >> 1)) * step] = sum / SHORTEST_RUN;
      }
    }
    return average;
  };
  const [level, upright] = [along(1, width, height, width), along(width, height, width, 1)];
  const lines: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const [across, down] = [level[i], upright[i]];
      if (across > 0.06 && across > down && across >= level[i - width] && across >= level[i + width]) lines.push(across);
      else if (down > 0.06 && down > across && down >= upright[i - 1] && down >= upright[i + 1]) lines.push(down);
    }
  }
  return lines.length > 0 ? percentile(lines, 0.9) : 0;
}

/**
 * The directions most of the drawing runs in, as pairs of angles at about a right angle. Another pair only counts
 * if some hallways run along it, so text and hatching at an angle don't add one.
 */
function findDirections(dark: Layer, limit: number, hallways: Hallway[]): [number, number][] {
  const edges = countEdges(dark, limit);
  const edgesAt = (degree: number, within: number) => {
    let sum = 0;
    for (let d = degree - within; d <= degree + within; d++) sum += edges[((d % 180) + 180) % 180];
    return sum;
  };
  const inPairs = Array.from({ length: 90 }, (_, degree) => edgesAt(degree, 2) + edgesAt(degree + 90, 2));
  const all = edges.reduce((sum, value) => sum + value, 0);
  const walked = hallways.reduce((sum, { length }) => sum + length, 0);
  const isHallway = (degree: number) => {
    const along = hallways.filter(({ angle }) => apart(angle / DEGREES, degree + 0.5) <= 8);
    return along.reduce((sum, { length }) => sum + length, 0) >= 0.08 * walked;
  };
  /** The exact angle near a degree, in radians. */
  const refine = (degree: number) => {
    const near = Array.from({ length: 11 }, (_, i) => degree + i - 5);
    const peak = near.reduce((best, d) => (edgesAt(d, 1) > edgesAt(best, 1) ? d : best));
    const weights = [-2, -1, 0, 1, 2].map((d) => ({ at: peak + d + 0.5, weight: edgesAt(peak + d, 0) }));
    const weight = weights.reduce((sum, each) => sum + each.weight, 0);
    const at = weight > 0 ? weights.reduce((sum, each) => sum + each.at * each.weight, 0) / weight : peak + 0.5;
    return (at > 135 ? at - 180 : at) * DEGREES;
  };

  const pairs: [number, number][] = [];
  const order = inPairs.map((_, degree) => degree).sort((p, q) => inPairs[q] - inPairs[p]);
  const taken: number[] = [];
  for (const degree of order) {
    if (pairs.length === MOST_DIRECTIONS || inPairs[degree] < 0.03 * all) break;
    if (taken.some((other) => apart(other, degree) <= 9)) continue;
    taken.push(degree);
    if (pairs.length > 0 && !isHallway(degree)) continue;
    const pair: [number, number] = [refine(degree), refine(degree + 90)];
    const isNew = pairs.flat().every((one) => pair.every((other) => apart(one / DEGREES, other / DEGREES) >= SAME_DIRECTION));
    if (isNew) pairs.push(pair);
  }
  return pairs;
}

/** Degrees between two directions when a right angle makes no difference. */
function apart(one: number, other: number): number {
  const degrees = (((one - other) % 90) + 90) % 90;
  return Math.min(degrees, 90 - degrees);
}

/** How much of the drawing's edges run at each degree from 0 to 179. */
function countEdges({ width, height, values }: Layer, limit: number): Float64Array {
  const edges = new Float64Array(180);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const [above, below] = [i - width, i + width];
      const right = 2 * (values[i + 1] - values[i - 1]) + values[above + 1] - values[above - 1] + values[below + 1] - values[below - 1];
      const down = 2 * (values[below] - values[above]) + values[below - 1] - values[above - 1] + values[below + 1] - values[above + 1];
      const strength = Math.abs(right) + Math.abs(down);
      if (strength < 2 * limit) continue;
      const degrees = Math.atan2(down, right) / DEGREES + 90; // An edge runs across the way it gets darker.
      edges[Math.floor(((degrees % 180) + 180) % 180) % 180] += strength;
    }
  }
  return edges;
}

/** How long the straight dark line through each dark pixel is in one direction. 0 if it's too short. */
function measureRuns({ width, height, values }: Layer, limit: number, angle: number): Uint16Array {
  // Walks along lines at this angle, one pixel at a time: to the right if it's rather level, or else down.
  const isLevel = Math.abs(Math.cos(angle)) >= Math.SQRT1_2;
  const [count, lines] = isLevel ? [width, height] : [height, width];
  const [step, next] = isLevel ? [1, width] : [width, 1];
  const slope = isLevel ? Math.tan(angle) : 1 / Math.tan(angle);
  const shift = Int32Array.from({ length: count }, (_, i) => Math.round(slope * i));
  const isDark = (i: number, line: number) =>
    values[i] >= limit || (line > 0 && values[i - next] >= limit) || (line < lines - 1 && values[i + next] >= limit);

  const runs = new Uint16Array(values.length);
  const mark = (first: number, from: number, to: number) => {
    const length = to - from + 1;
    for (let i = from; i <= to; i++) {
      const line = first + shift[i];
      for (let beside = Math.max(0, line - 1); beside <= Math.min(lines - 1, line + 1); beside++) {
        const pixel = beside * next + i * step;
        if (values[pixel] >= limit && runs[pixel] < length) runs[pixel] = length;
      }
    }
  };
  const [lowest, highest] = [Math.min(0, shift[count - 1]), Math.max(0, shift[count - 1])];
  for (let first = -highest; first < lines - lowest; first++) {
    let [from, last, solid] = [-1, -1, 0];
    for (let i = 0; i <= count; i++) {
      const line = i < count ? first + shift[i] : -1;
      if (line >= 0 && line < lines && isDark(line * next + i * step, line)) {
        if (from < 0) [from, solid] = [i, 0];
        last = i;
        solid++;
      } else if (from >= 0 && (i - last > WIDEST_BREAK || i === count)) {
        const length = last - from + 1;
        if (length >= SHORTEST_RUN && solid >= SOLID * length) mark(first, from, last);
        from = -1;
      }
    }
  }
  return runs;
}

/** 1 where the longest run through a pixel belongs to this pair of directions, or nearly so. */
function longestHere(runs: Uint16Array[][], pair: number): Uint8Array {
  const isMine = new Uint8Array(runs[pair][0].length);
  for (let i = 0; i < isMine.length; i++) {
    const mine = Math.max(runs[pair][0][i], runs[pair][1][i]);
    let others = 0;
    for (let p = 0; p < runs.length; p++) if (p !== pair) others = Math.max(others, runs[p][0][i], runs[p][1][i]);
    if (mine > 0 && mine >= 0.75 * others) isMine[i] = 1;
  }
  return isMine;
}

/** The pixels with a run, in groups that touch each other. */
function groupPixels(runs: Uint16Array, isMine: Uint8Array, { width, height }: Pixels): number[][] {
  const isPart = (i: number) => runs[i] > 0 && isMine[i] === 1;
  return connect(width, height, isPart).filter((group) => group.length >= SMALLEST_GROUP);
}

type PlainBar = Omit<Bar, "ink">;
/** A pixel seen along the direction of its run. */
type Spot = { along: number; beside: number };
type Line = { at: number; slope: number; reach: number };

/**
 * The bars in a group of pixels. A group can hold several walls next to each other, linked by one that crosses them.
 * So this takes the strongest straight line out, and then looks at what's left.
 */
function fitBars(group: number[], width: number, angle: number): PlainBar[] {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const bars: PlainBar[] = [];
  let left = group.map((i): Spot => {
    const [x, y] = [(i % width) + 0.5, Math.floor(i / width) + 0.5];
    return { along: x * cos + y * sin, beside: y * cos - x * sin };
  });
  while (left.length >= SMALLEST_GROUP) {
    const line = strongestLine(left);
    const isOn = ({ along, beside }: Spot) => Math.abs(beside - line.at - line.slope * along) <= line.reach;
    for (const { from, to, count } of unbroken(left.filter(isOn))) {
      const [length, middle] = [to - from + 1, (from + to) / 2];
      const side = line.at + line.slope * middle;
      const place = { x: middle * cos - side * sin, y: middle * sin + side * cos };
      if (count >= THINNEST * length) bars.push({ ...place, length, thickness: count / length, angle: angle + Math.atan(line.slope) });
    }
    const others = left.filter((spot) => !isOn(spot));
    if (others.length === left.length) break;
    left = others;
  }
  return bars;
}

/** Starts from the row with the most pixels, and then turns and moves the line until it fits the ones around it. */
function strongestLine(spots: Spot[]): Line {
  const rows = new Map<number, number>();
  for (const { beside } of spots) rows.set(Math.round(beside), (rows.get(Math.round(beside)) ?? 0) + 1);
  const [best, most] = [...rows].reduce((one, other) => (other[1] > one[1] ? other : one));
  const edge = (step: 1 | -1) => {
    let row = best;
    while ((rows.get(row + step) ?? 0) >= most / 2) row += step;
    return row;
  };
  const [top, bottom] = [edge(-1), edge(1)];
  let line: Line = { at: (top + bottom) / 2, slope: 0, reach: (bottom - top) / 2 + 1 };
  for (let round = 0; round < 4; round++) {
    const near = spots.filter(({ along, beside }) => Math.abs(beside - line.at - line.slope * along) <= line.reach);
    if (near.length < SMALLEST_GROUP) break;
    line = fitLine(near);
  }
  return line;
}

/** The line with the least distance to all spots, and how far they spread to its sides. */
function fitLine(spots: Spot[]): Line {
  const mean = (value: (spot: Spot) => number) => spots.reduce((sum, spot) => sum + value(spot), 0) / spots.length;
  const [along, beside] = [mean((spot) => spot.along), mean((spot) => spot.beside)];
  const spread = mean((spot) => (spot.along - along) ** 2);
  const width = mean((spot) => (spot.beside - beside) ** 2);
  // A thing that is about as wide as it is long has no direction of its own.
  const slope = spread > 16 * width ? mean((spot) => (spot.along - along) * (spot.beside - beside)) / spread : 0;
  const at = beside - slope * along;
  const off = Math.sqrt(mean((spot) => (spot.beside - at - slope * spot.along) ** 2));
  return { at, slope, reach: HALF_OF_A_BAR * off + 1 };
}

/** The stretches of a line without a break, such as a door. */
function unbroken(spots: Spot[]): { from: number; to: number; count: number }[] {
  const stretches: { from: number; to: number; count: number }[] = [];
  for (const { along } of spots.sort((p, q) => p.along - q.along)) {
    const last = stretches[stretches.length - 1];
    if (last && along - last.to <= WIDEST_BREAK + 1) {
      last.to = along;
      last.count++;
    } else stretches.push({ from: along, to: along, count: 1 });
  }
  return stretches;
}

/** The short walls that stand alone between two doors. */
function findBetweenDoors(bars: PlainBar[], { width, height, values }: Layer, limit: number): PlainBar[] {
  const isDark = ({ x, y }: XY) => x >= 0 && y >= 0 && x < width && y < height && values[Math.floor(y) * width + Math.floor(x)] >= limit;
  return bars.flatMap((bar) => {
    const inLine = bars.filter((other) => other !== bar && compare(bar, other).beside <= SAME_LINE && compare(bar, other).degrees <= SAME_LINE);
    const next = inLine.sort((p, q) => compare(bar, p).from - compare(bar, q).from).find((other) => compare(bar, other).from > bar.length / 2);
    if (!next || compare(bar, next).from - bar.length / 2 > TWO_DOORS) return [];

    // From the end of this wall to the start of the next one.
    const start = endsOf(bar).b;
    const end = [endsOf(next).a, endsOf(next).b].sort((p, q) => Math.hypot(p.x - start.x, p.y - start.y) - Math.hypot(q.x - start.x, q.y - start.y))[0];
    const [length, angle] = [Math.hypot(end.x - start.x, end.y - start.y), Math.atan2(end.y - start.y, end.x - start.x)];
    const thickness = Math.min(bar.thickness, next.thickness);
    const gap = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, length, thickness, angle };
    const isSolid = (along: number) =>
      [-0.25, 0, 0.25].every((share) => {
        const side = share * thickness;
        return isDark({ x: start.x + along * Math.cos(angle) - side * Math.sin(angle), y: start.y + along * Math.sin(angle) + side * Math.cos(angle) });
      });
    const spots = Array.from({ length: Math.ceil(length) }, (_, i) => i).filter(isSolid).map((along) => ({ along, beside: 0 }));
    return unbroken(spots).flatMap(({ from, to }) => {
      if (to - from < SHORTEST_BETWEEN || from < NARROWEST_DOOR || length - to < NARROWEST_DOOR) return [];
      const piece = partOf(gap, from - length / 2, to - length / 2);
      const { a, b } = endsOf(piece);
      const isReached = bars.some(
        (other) =>
          degreesApart(other.angle, angle) > 45 && [endsOf(other).a, endsOf(other).b].some((corner) => distanceToLine(corner, a, b) <= thickness),
      );
      return isReached ? [{ ...piece, isBetweenDoors: true }] : [];
    });
  });
}

type Box = { middle: XY; half: number; sides: Bar[] };

/** Marks the boxes around symbols, and lets the walls that end at one go on behind it. */
function markBoxes(bars: Bar[], isColored: Uint8Array, picture: Pixels): Bar[] {
  const boxes = findSymbols(isColored, picture).flatMap(({ middle, size }): Box[] => {
    // Each side of a square is half its own length away from the middle.
    const sides = bars.filter((bar) => {
      const { along, beside } = seenFrom(bar, middle);
      const quarter = bar.length / 4;
      return bar.length <= MOST_ROOM * size && Math.abs(along) <= quarter && Math.abs(Math.abs(beside) - 2 * quarter) <= quarter;
    });
    const ways = sides.map(({ x, y }) => Math.round(Math.atan2(y - middle.y, x - middle.x) / (90 * DEGREES)));
    if (new Set(ways.map((way) => (way + 4) % 4)).size < BOX_SIDES) return [];
    return [{ middle, half: percentile(sides.map((side) => Math.abs(seenFrom(side, middle).beside)), 0.5), sides }];
  });
  const sides = new Set(boxes.flatMap((box) => box.sides));
  return bars.map((bar) => (sides.has(bar) ? { ...bar, isBox: true } : boxes.reduce(goOnBehind, bar)));
}

/** Small separate things in color. */
function findSymbols(isColored: Uint8Array, { width, height }: Pixels): { middle: XY; size: number }[] {
  const [smallest, largest] = SYMBOL;
  return connect(width, height, (i) => isColored[i] === 1).flatMap((pixels) => {
    if (pixels.length > largest ** 2) return [];
    const [across, down] = [spread(pixels.map((i) => i % width)), spread(pixels.map((i) => Math.floor(i / width)))];
    const size = Math.max(across.size, down.size);
    return size >= smallest && size <= largest ? [{ middle: { x: across.middle, y: down.middle }, size }] : [];
  });
}

/** A wall that ends at a box reaches to the other side of it. */
function goOnBehind(bar: Bar, { middle, half }: Box): Bar {
  const { along, beside } = seenFrom(bar, middle);
  const gap = Math.abs(along) - bar.length / 2;
  if (Math.abs(beside) > half || gap <= 0 || gap > half + AT_THE_BOX) return bar;
  return along > 0 ? partOf(bar, -bar.length / 2, along + half) : partOf(bar, along - half, bar.length / 2);
}

/** The middle and the size of what pixels cover in one direction. */
function spread(pixels: number[]): { middle: number; size: number } {
  const [first, last] = [Math.min(...pixels), Math.max(...pixels)];
  return { middle: (first + last + 1) / 2, size: last - first + 1 };
}

/** How dark a bar is in red, green and blue. */
function inkOf({ x, y, length, angle }: PlainBar, channels: Float32Array[], { width, height }: Pixels): XYZ {
  const ink: XYZ = [0, 0, 0];
  let count = 0;
  for (let along = -length / 2; along <= length / 2; along += 2) {
    const [column, row] = [Math.floor(x + along * Math.cos(angle)), Math.floor(y + along * Math.sin(angle))];
    if (column < 0 || row < 0 || column >= width || row >= height) continue;
    const i = row * width + column;
    channels.forEach((channel, c) => (ink[c] += Math.max(0, -Math.log(Math.max(0.1, channel[i])))));
    count++;
  }
  return ink.map((value) => value / Math.max(1, count)) as XYZ;
}

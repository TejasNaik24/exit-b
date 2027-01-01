import { fromCorners, move } from "../floor/straighten";
import type { Size, Straight, XY } from "../floor/types";
import { DEGREES } from "./geometry";
import { grey, paperTiles, spreadTiles } from "./paper";
import { percentile, type Pixels } from "./pixels";
import { drawSheet, MARGIN } from "./sheet";

// Gemini's corners can be a bit off, and then the walls lean after straightening. This turns the map until the
// printed walls are level and upright.

const ROUNDS = 3;
const PER_UNIT = 5; // Half of what the walls are traced at. It's enough for angles, and four times as fast.
const PAPER_TILE = 20;
const INK = 0.25; // Darker than the paper by this share.

const [MOST_LEAN, STEP] = [12, 0.25]; // Degrees to try, and how finely.
const MOST_TILT = 9; // Degrees. Walls that lean more weren't meant to be level.
const CLEAR_PEAK = 3; // Times better than the usual angle. Less is text and icons.
const PARTS = 3; // The map leans differently on the left than on the right, so it's measured in three parts.

/** How far walls lean in one part of the map, in degrees. `at` is the middle of the part, from 0 to 1 across the map. */
type Lean = { at: number; degrees: number };

/** The same straightened map, turned until its printed walls are level and upright. Never worse than before. */
export function level(pixels: Pixels, photo: Size, straight: Straight, isLightOnDark: boolean): Straight {
  let [best, leastLean] = [straight, Infinity];
  let current = straight;
  for (let round = 0; ; round++) {
    const leans = measureLeans(drawSheet(pixels, photo, current, PER_UNIT), isLightOnDark);
    const worst = Math.max(0, ...[...leans.across, ...leans.down].map(({ degrees }) => Math.abs(degrees)));
    if (worst < leastLean) [best, leastLean] = [current, worst];
    if (worst <= STEP || round === ROUNDS) return best;
    const next = fromCorners(turnSides(current, leans).map((corner) => move(current.toPhoto, corner)), photo);
    if (!next) return best;
    current = next;
  }
}

/** The corners of the map after turning each side by how far the walls next to it lean. In floor units. */
function turnSides({ width, depth }: Straight, { across, down }: Leans): XY[] {
  const side = (at: XY, lean: Lean[], place: number, isUpright: boolean) => {
    const degrees = Math.max(-MOST_TILT, Math.min(MOST_TILT, leanAt(lean, place)));
    const angle = (isUpright ? 90 + degrees : degrees) * DEGREES;
    return { at, direction: { x: Math.cos(angle), y: Math.sin(angle) } };
  };
  const [top, bottom] = [side({ x: width / 2, y: 0 }, across, 0, false), side({ x: width / 2, y: depth }, across, 1, false)];
  const [left, right] = [side({ x: 0, y: depth / 2 }, down, 0, true), side({ x: width, y: depth / 2 }, down, 1, true)];
  return [meet(top, left), meet(top, right), meet(bottom, right), meet(bottom, left)];
}

type Line = { at: XY; direction: XY };
function meet({ at: p, direction: d }: Line, { at: q, direction: e }: Line): XY {
  const along = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / (d.x * e.y - d.y * e.x);
  return { x: p.x + along * d.x, y: p.y + along * d.y };
}

/** How far walls lean at one place across the map, from the parts that had a clear answer. */
function leanAt(leans: Lean[], place: number): number {
  if (leans.length === 0) return 0;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [at, degrees] = [mean(leans.map((lean) => lean.at)), mean(leans.map((lean) => lean.degrees))];
  const spread = leans.reduce((sum, lean) => sum + (lean.at - at) ** 2, 0);
  const slope = spread > 0 ? leans.reduce((sum, lean) => sum + (lean.at - at) * (lean.degrees - degrees), 0) / spread : 0;
  return degrees + slope * (place - at);
}

/** `across`: how far level walls lean, from top to bottom. `down`: how far upright ones lean, from left to right. */
type Leans = { across: Lean[]; down: Lean[] };

function measureLeans(sheet: Pixels, isLightOnDark: boolean): Leans {
  const ink = findInk(sheet, isLightOnDark);
  const margin = MARGIN * PER_UNIT;
  const parts = (size: number) =>
    Array.from({ length: PARTS }, (_, part) => {
      const inner = size - 2 * margin;
      return { at: (part + 0.5) / PARTS, from: margin + (part / PARTS) * inner, to: margin + ((part + 1) / PARTS) * inner };
    });
  const measure = (size: number, isUpright: boolean) =>
    parts(size).flatMap(({ at, from, to }) => {
      const own = ink.filter(({ x, y }) => (isUpright ? x : y) >= from && (isUpright ? x : y) < to);
      const degrees = clearestAngle(own, isUpright);
      return degrees === null ? [] : [{ at, degrees }];
    });
  return { across: measure(sheet.height, false), down: measure(sheet.width, true) };
}

/** The pixels that are darker than the paper. */
function findInk(sheet: Pixels, isLightOnDark: boolean): XY[] {
  const { width, height, data } = sheet;
  const brightness = (i: number) => (isLightOnDark ? 255 - grey(data, i) : grey(data, i));
  const paper = spreadTiles(paperTiles(sheet, PAPER_TILE, brightness), width, height);
  const ink: XY[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (1 - brightness(i * 4) / paper[i] > INK) ink.push({ x, y });
    }
  }
  return ink;
}

/**
 * The angle most lines run at, in degrees from level or upright. Seen from that angle, the ink of a line falls
 * into one narrow bin, and the bins next to it stay empty. null if no angle stands out.
 */
function clearestAngle(ink: XY[], isUpright: boolean): number | null {
  if (ink.length === 0) return null;
  const angles = Array.from({ length: (2 * MOST_LEAN) / STEP + 1 }, (_, i) => -MOST_LEAN + i * STEP);
  const reach = ink.reduce((most, { x, y }) => Math.max(most, x, y), 0) * 1.5;
  const scores = angles.map((degrees) => {
    const [cos, sin] = [Math.cos(degrees * DEGREES), Math.sin(degrees * DEGREES)];
    const bins = new Float64Array(Math.ceil(2 * reach) + 2);
    for (const { x, y } of ink) bins[Math.round((isUpright ? x * cos + y * sin : y * cos - x * sin) + reach)]++;
    let score = 0;
    for (let i = 1; i < bins.length; i++) score += (bins[i] - bins[i - 1]) ** 2;
    return score;
  });
  const best = scores.indexOf(Math.max(...scores));
  return scores[best] >= CLEAR_PEAK * percentile(scores, 0.5) ? angles[best] : null;
}

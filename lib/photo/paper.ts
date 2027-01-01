import { move, straighten } from "../floor/straighten";
import type { PaperLight, Size, XY } from "../floor/types";
import type { Sign } from "../sign/schema";
import { percentile, type Pixels } from "./pixels";

// How bright the paper is in every part of a picture. Dividing by it takes out shadows and glare.

const TILES = 40; // Along the longer side, so a tile is 40 pixels wide in a photo of 1600.
const PAPER = 0.85; // Most of a sign is paper, so this share of a tile is darker than its paper.
const BLACKEST = 0.01; // Share of the map that is as dark as its ink gets.
const PALEST_BLACK = 0.6; // A map with hardly any ink shouldn't get its specks turned black.
const SAMPLES = 200; // Places to look at along the longer side of the map.

// A short stretch across some lines is mostly paper, so its middle value is close to its brightest one. On a sign in
// white on black it's close to the darkest. The stretches are short so that the reflection of a lamp isn't taken for ink.
const STRETCH = 12; // Places next to each other.
const CLEAR = 0.5; // Times the contrast of the clearest stretches. The others have no lines.
const LIGHT_ON_DARK = 0.45; // From 0, the darkest, to 1. The one sign in white on black is at 0.21, the others start at 0.79.

/** One value for each tile, row by row, in tiles that fill a whole picture. */
export type Tiles = { columns: number; rows: number; values: number[] };

/** Brightness counts from the other end when `swap` is true: 1 minus the brightness of the pixel. */
export function readPaper(pixels: Pixels, photo: Size, sign: Sign): PaperLight {
  return finish(readPaperInSteps(pixels, photo, sign));
}

/** The same with a break after every row of tiles, for when it has to run on the page itself. */
export function* readPaperInSteps(pixels: Pixels, photo: Size, sign: Sign): Generator<void, PaperLight> {
  const places = placesOnMap(sign, photo);
  const greys = places.map((place) => greyAt(pixels, place));
  const swap = isLightOnDark(greys);
  const { data } = pixels;
  const size = Math.max(pixels.width, pixels.height) / TILES;
  const { columns, rows, values } = yield* measureTiles(pixels, size, (i) => (swap ? 255 - grey(data, i) : grey(data, i)));
  const shares = places.map((place, i) => (swap ? 255 - greys[i] : greys[i]) / valueAt({ columns, rows, values }, place));
  const black = Math.min(PALEST_BLACK, percentile(shares, BLACKEST));
  return { columns, rows, paper: values.map((value) => value / 255), black, swap };
}

/** The brightness of the paper in tiles about `size` pixels wide. `brightness` gives the one of the pixel at a place in `data`. */
export function paperTiles(pixels: Pixels, size: number, brightness: (i: number) => number): Tiles {
  return finish(measureTiles(pixels, size, brightness));
}

function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

function* measureTiles(pixels: Pixels, size: number, brightness: (i: number) => number): Generator<void, Tiles> {
  const { width, height } = pixels;
  const [columns, rows] = [width, height].map((side) => Math.max(1, Math.round(side / size)));
  const values: number[] = [];
  for (let row = 0; row < rows; row++) {
    const [top, bottom] = [row, row + 1].map((edge) => Math.floor((edge / rows) * height));
    for (let column = 0; column < columns; column++) {
      const [left, right] = [column, column + 1].map((edge) => Math.floor((edge / columns) * width));
      values.push(paperIn(pixels, { left, right, top, bottom }, brightness));
    }
    yield;
  }
  return smooth(smooth({ columns, rows, values }));
}

/** The brightness of the paper in a part of a picture. Every other pixel is enough for that. */
function paperIn({ width }: Pixels, part: Record<"left" | "right" | "top" | "bottom", number>, brightness: (i: number) => number) {
  const counts = new Uint32Array(256);
  let total = 0;
  for (let y = part.top; y < part.bottom; y += 2) {
    for (let x = part.left; x < part.right; x += 2) {
      counts[Math.round(brightness((y * width + x) * 4))]++;
      total++;
    }
  }
  let value = 0;
  for (let below = counts[0]; below < PAPER * total; below += counts[value]) value++;
  return Math.max(1, value);
}

/** Gives each tile the average of itself and the eight around it. */
function smooth({ columns, rows, values }: Tiles): Tiles {
  const average = (_: number, i: number) => {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    let [sum, count] = [0, 0];
    for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
      for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
        sum += values[y * columns + x];
        count++;
      }
    }
    return sum / count;
  };
  return { columns, rows, values: values.map(average) };
}

/** The value at a place, going smoothly from the middle of one tile to the next. Places go from 0 to 1. */
export function valueAt({ columns, rows, values }: Tiles, { x, y }: XY): number {
  const [left, right, across] = between(x, columns);
  const [top, bottom, down] = between(y, rows);
  const upper = values[top * columns + left] * (1 - across) + values[top * columns + right] * across;
  const lower = values[bottom * columns + left] * (1 - across) + values[bottom * columns + right] * across;
  return upper * (1 - down) + lower * down;
}

/** The two tiles a place lies between, and how close it is to the second. */
function between(place: number, count: number): [number, number, number] {
  const tile = Math.min(count - 1, Math.max(0, place * count - 0.5));
  const first = Math.floor(tile);
  return [first, Math.min(count - 1, first + 1), tile - first];
}

/** `valueAt` for every pixel of a picture. */
export function spreadTiles({ columns, rows, values }: Tiles, width: number, height: number): Float32Array {
  const spread = new Float32Array(width * height);
  const acrossAt = Array.from({ length: width }, (_, x) => between((x + 0.5) / width, columns));
  const row = new Float32Array(columns);
  for (let y = 0; y < height; y++) {
    const [top, bottom, down] = between((y + 0.5) / height, rows);
    for (let c = 0; c < columns; c++) row[c] = values[top * columns + c] * (1 - down) + values[bottom * columns + c] * down;
    for (let x = 0; x < width; x++) {
      const [left, right, across] = acrossAt[x];
      spread[y * width + x] = row[left] * (1 - across) + row[right] * across;
    }
  }
  return spread;
}

/** Is this drawn in white on black? `greys` is how bright places all over it are, row by row. */
export function isLightOnDark(greys: number[]): boolean {
  const stretches = Array.from({ length: Math.floor(greys.length / STRETCH) }, (_, i) => {
    const sorted = greys.slice(i * STRETCH, (i + 1) * STRETCH).sort((p, q) => p - q);
    const [dark, middle, bright] = [sorted[0], sorted[STRETCH / 2], sorted[STRETCH - 1]];
    return { contrast: bright - dark, middle: (middle - dark) / (bright - dark) };
  });
  const clearest = percentile(stretches.map(({ contrast }) => contrast), 0.9);
  const withLines = stretches.filter(({ contrast }) => contrast > 0 && contrast >= CLEAR * clearest);
  return percentile(withLines.map(({ middle }) => middle), 0.5) < LIGHT_ON_DARK;
}

/** The brightness of the pixel at a place in `data`, from 0 to 255. */
export const grey = (data: Uint8ClampedArray, i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];

function greyAt({ width, height, data }: Pixels, { x, y }: XY): number {
  const column = Math.min(width - 1, Math.max(0, Math.floor(x * width)));
  const row = Math.min(height - 1, Math.max(0, Math.floor(y * height)));
  return grey(data, (row * width + column) * 4);
}

/** A grid of places all over the map, as shares of the photo. */
function placesOnMap(sign: Sign, photo: Size): XY[] {
  const { toPhoto, width, depth } = straighten(sign.mapCorners, photo);
  const step = 100 / SAMPLES;
  const places: XY[] = [];
  for (let y = step / 2; y < depth; y += step) {
    for (let x = step / 2; x < width; x += step) {
      const place = move(toPhoto, { x, y });
      places.push({ x: place.x / photo.width, y: place.y / photo.height });
    }
  }
  return places;
}

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { move } from "../floor/straighten";
import type { Size, Straight, Wall, XY } from "../floor/types";
import { reading } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import { distanceToLine, type Bar, type Hallway } from "./geometry";
import type { Pixels } from "./pixels";

// Real photos with their readings, and how to compare walls. Only for tests. Only the three samples are in the repo.

export type Photo = { pixels: Pixels; photo: Size; sign: Sign };

const RESULTS = "results/first-score";
export const hasResults = existsSync(RESULTS);

export async function sample(id: "hotel" | "apartments" | "office"): Promise<Photo> {
  const folder = join("public", "samples", id);
  const sign = JSON.parse(readFileSync(join(folder, "reading.json"), "utf8")) as Sign;
  return { ...(await load(join(folder, "photo.jpg"))), sign };
}

/** A sign from the first score, by its number, such as "09". */
export async function firstScore(number: string): Promise<Photo> {
  const folder = readdirSync(RESULTS).find((name) => name.startsWith(`${number}-`))!;
  return { ...(await load(join(RESULTS, folder, "photo.jpg"))), sign: reading(`first/${number}`).sign };
}

/** As the browser has it: upright, and 1600 pixels on its longest side or smaller. */
async function load(path: string): Promise<{ pixels: Pixels; photo: Size }> {
  const { data, info } = await sharp(path)
    .autoOrient()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  return { pixels: { width, height, data: new Uint8ClampedArray(data) }, photo: { width, height } };
}

export const share = <T>(items: T[], isTrue: (item: T) => boolean) => items.filter(isTrue).length / items.length;

/** How far it is to the closest wall. */
export const nearest = (walls: Wall[], p: XY) => Math.min(...walls.map(({ a, b }) => distanceToLine(p, a, b)));

/** A point at least every `step` along each wall. */
export const pointsOn = (walls: Wall[], step = 0.5): XY[] =>
  walls.flatMap(({ a, b }) => {
    const count = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
    return Array.from({ length: count + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / count, y: a.y + ((b.y - a.y) * i) / count }));
  });

/** From floor units to where the walls are on the photo. */
export const onPhoto = (walls: Wall[], { toPhoto }: Straight): Wall[] => walls.map(({ a, b }) => ({ a: move(toPhoto, a), b: move(toPhoto, b) }));

/** A wall on the straightened map, from one end to the other. */
export const bar = (x1: number, y1: number, x2: number, y2: number, thickness = 4): Bar => ({
  x: (x1 + x2) / 2,
  y: (y1 + y2) / 2,
  length: Math.hypot(x2 - x1, y2 - y1),
  thickness,
  angle: Math.atan2(y2 - y1, x2 - x1),
  ink: [1, 1, 1],
});

/** A hallway on the straightened map, with an exit at both ends. */
export const hallway = (x1: number, y1: number, x2: number, y2: number): Hallway => ({
  from: { x: x1, y: y1 },
  to: { x: x2, y: y2 },
  length: Math.hypot(x2 - x1, y2 - y1),
  angle: Math.atan2(y2 - y1, x2 - x1),
  leadsOut: [true, true],
});

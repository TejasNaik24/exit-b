import { straighten } from "../floor/straighten";
import type { Picture, Size, Straight } from "../floor/types";
import type { Sign } from "../sign/schema";
import { findBars } from "./bars";
import { measureFit } from "./fit";
import { endsOf } from "./geometry";
import { level } from "./level";
import { neaten, neatenOutline } from "./neat";
import { findOutline } from "./outline";
import { readPaper } from "./paper";
import type { Pixels } from "./pixels";
import { drawSheet, hallwaysOn, PER_UNIT, toFloor } from "./sheet";
import { findLines, findWalls } from "./trace";
import { looksWhole } from "./whole";

// What our own code sees in the photo of a sign, without asking Gemini: the light on the paper, how the map lies, and
// the printed walls.

const LEAST_FIT = 0.3;
const [FEWEST_WALLS, MOST_WALLS] = [30, 400]; // With fewer the lines are too faint, and with more they aren't walls.

export type Walls = Pick<Picture, "walls" | "halfWidth" | "outline">;
export type Part = Pick<Picture, "light"> | Pick<Picture, "straight"> | Walls;

/** `pixels` is the photo, and can be smaller than `photo`. All results count in pixels of `photo` and in floor units. */
export function readPhoto(pixels: Pixels, photo: Size, sign: Sign): Picture {
  return Object.assign({}, ...readInParts(pixels, photo, sign)) as Picture;
}

/** The same, one part after the other, so that the first ones can be used while the walls take a moment longer. */
export function* readInParts(pixels: Pixels, photo: Size, sign: Sign): Generator<Part, void> {
  const light = readPaper(pixels, photo, sign);
  yield { light };
  const straight = level(pixels, photo, straighten(sign.mapCorners, photo), light.swap);
  yield { straight };
  yield readWalls(pixels, photo, sign, straight, light.swap);
}

/** Clean beats complete: no walls at all if they don't fit the reading or have gaps that look broken. */
function readWalls(pixels: Pixels, photo: Size, sign: Sign, straight: Straight, isLightOnDark: boolean): Walls {
  const sheet = drawSheet(pixels, photo, straight);
  const hallways = hallwaysOn(sign, photo, straight);
  const lines = findLines(findBars(sheet, isLightOnDark, hallways), hallways);
  const { score, halfWidth } = measureFit(lines, hallways);
  const nothing = { walls: null, halfWidth: halfWidth === null ? null : halfWidth / PER_UNIT, outline: null };
  if (halfWidth === null || !(score >= LEAST_FIT)) return nothing;

  const walls = findWalls(lines, hallways, halfWidth);
  if (walls.length < FEWEST_WALLS || walls.length > MOST_WALLS) return nothing;
  const outline = findOutline(walls, hallways, halfWidth, sheet);
  if (!outline || !looksWhole(walls, outline, hallways, halfWidth)) return nothing;

  const ends = walls.map(endsOf).map(({ a, b }) => ({ a: toFloor(a), b: toFloor(b) }));
  const neat = neaten(ends, halfWidth / PER_UNIT);
  return { ...nothing, walls: neat, outline: neatenOutline(outline.map(toFloor), neat) };
}

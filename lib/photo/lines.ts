import type { Wall } from "../floor/types";
import { findBars } from "./bars";
import { degreesApart, endsOf, groupLinked, touches, type Bar } from "./geometry";
import { grey, isLightOnDark } from "./paper";
import type { Pixels } from "./pixels";
import { findLines } from "./trace";

// The straight lines in a photo before anyone has said where its map is. This is only something to watch while Gemini
// reads: some of them belong to frames and icons, so nothing may be built on them.

const LOOK_AT = 61; // Every so many pixels, to see if the sign is light on dark. Odd, so it isn't always the same column.
const AT_AN_ANGLE = 30; // Degrees.
const TOUCHING = 8; // Pixels.
const FEWEST = 6; // The walls of a building hold together. A frame has four lines, and a letter even fewer.

/** In the pixels of the picture, long ones first. */
export function traceLines(pixels: Pixels): Wall[] {
  const { data } = pixels;
  const greys = Array.from({ length: Math.ceil(data.length / 4 / LOOK_AT) }, (_, i) => grey(data, i * LOOK_AT * 4));
  const lines = findLines(findBars(pixels, isLightOnDark(greys), []), []);
  const meet = (one: Bar, other: Bar) => degreesApart(one.angle, other.angle) >= AT_AN_ANGLE && touches(one, other, TOUCHING);
  return groupLinked(lines, meet)
    .filter((group) => group.length >= FEWEST)
    .flat()
    .sort((one, other) => other.length - one.length)
    .map(endsOf);
}

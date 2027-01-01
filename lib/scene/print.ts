import type { Matrix, PaperLight, Size, Straight } from "../floor/types";
import { type Pixels, warp } from "../photo/pixels";
import { type Look, rgbOf } from "./look";

/**
 * The printed map as it lies on the floor: straight, in gray, and with clean paper in the floor's color. Printed
 * green would look like a way out, and red like something in the way. The shader called sheet does the same with 3D. `size` is what the reading counts in, and `sharpness` is pixels per floor unit.
 */
export function printOf(
  photo: Pixels, size: Size, { toPhoto, width, depth }: Straight, light: PaperLight | null, { floor, print }: Pick<Look, "floor" | "print">, sharpness: number,
): Pixels {
  const wanted: Size = { width: Math.round(width * sharpness), height: Math.round(depth * sharpness) };
  /** From a pixel of the new picture to where that is in the old one, which covers the whole photo. */
  const from = (old: Size): Matrix =>
    toPhoto.map((value, i) => value * [old.width / size.width, old.height / size.height, 1][Math.floor(i / 3)] * (i % 3 === 2 ? 1 : 1 / sharpness));
  const straight = warp(photo, wanted.width, wanted.height, from(photo));
  const paper = light && warp(paperOf(light), wanted.width, wanted.height, from({ width: light.columns, height: light.rows }));
  const { black, swap } = light ?? { black: 0, swap: false };

  const tint = rgbOf(floor);
  const { data } = straight;
  for (let i = 0; i < data.length; i += 4) {
    const shine = paper ? Math.max(12, paper.data[i]) : 255;
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const ink = Math.min(1, Math.max(0, ((swap ? 255 - gray : gray) / shine - black) / (1 - black)));
    for (let c = 0; c < 3; c++) data[i + c] = tint[c] * (1 + (ink - 1) * print);
  }
  return straight;
}

/** The brightness of the paper as a small grey picture. */
function paperOf({ columns, rows, paper }: PaperLight): Pixels {
  return { width: columns, height: rows, data: Uint8ClampedArray.from(paper.flatMap((value) => [value * 255, value * 255, value * 255, 255])) };
}

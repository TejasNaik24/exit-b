import type { Size } from "../floor/types";

const SHARPEST = 2; // Pixels per CSS pixel. More costs a phone a lot and nobody sees it.

/**
 * How many real pixels the 3D picture gets. One too many or too few makes all of it a bit soft.
 * `exact` is the browser's own number. Safari doesn't tell it.
 */
export function pixelsFor({ width, height }: Size, ratio: number, exact: Size | null): Size {
  const scale = Math.min(SHARPEST, ratio);
  const wanted = exact && ratio <= SHARPEST ? exact : { width: Math.round(width * scale), height: Math.round(height * scale) };
  return { width: Math.max(1, wanted.width), height: Math.max(1, wanted.height) };
}

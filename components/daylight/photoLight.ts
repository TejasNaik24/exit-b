import { beamFrom, cornersOf, doorOf, grow, type Strip } from "@/lib/daylight/beam";
import { boxOf } from "@/lib/floor/light";
import type { Rect, XY } from "@/lib/floor/types";
import type { Lamp, Spot } from "./Wall";

const AROUND = 1.02; // The light on the map is a little bigger than the map.

type Props = {
  photoAt: Rect;
  /** The door beside the photo. */
  ajar: Rect;
  /** The corners of the map in the photo, on the page. null: not found yet. */
  map: XY[] | null;
  /** The strip of light that lies across the photo until then. */
  strip: Strip;
  /** All of the photo is lit, because 3D takes over from there in full light. */
  isWhole: boolean;
  isReading: boolean;
  /** One pixel of the drawing. */
  p: number;
};

/** The light on a photo that Gemini reads. Once the map is found, the door beside it opens, and its light falls on exactly that shape. */
export function photoLight({ photoAt, ajar, map, strip, isWhole, isReading, p }: Props): { wide: Lamp; spot: Spot } {
  const corners = map && around(map);
  const right = ajar.x + ajar.width;
  const wedge = corners ? [{ x: right, y: ajar.y }, corners[0], corners[3], { x: right, y: ajar.y + ajar.height }] : undefined;
  return {
    wide: { name: "wide", beam: corners && beamFrom(doorOf(ajar, [boxOf(corners)]), [boxOf(corners)], p), isOpen: isReading && corners !== null, within: wedge },
    spot: { ...opened(isWhole || !corners ? cornersOf(grow(photoAt, 14 * p)) : corners, strip), isOpen: isWhole || (isReading && corners !== null) },
  };
}

/** The strip of light starts at its door. Left of it there's only wall. */
export const besideDoor = (ajar: Rect, photoAt: Rect): XY[] =>
  cornersOf({ x: ajar.x + ajar.width - 4, y: 0, width: 2 * photoAt.width + photoAt.x, height: 3 * photoAt.height + photoAt.y });

/** A point of a photo that is `whole` pixels wide, on the page. */
export const onPhoto = ({ x, y, width }: Rect, point: XY, whole: number): XY => ({ x: x + (point.x * width) / whole, y: y + (point.y * width) / whole });

function around(corners: XY[]): XY[] {
  const middle = { x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length, y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length };
  return corners.map(({ x, y }) => ({ x: middle.x + (x - middle.x) * AROUND, y: middle.y + (y - middle.y) * AROUND }));
}

/** Any shape with four corners, and the slit it opens from: where the strip of light crosses it. */
function opened(shape: XY[], { angle, post }: Strip): Pick<Spot, "shape" | "slit"> {
  return {
    shape,
    slit: shape.map((corner) => {
      const along = (corner.x - post.x) * Math.cos(angle) + (corner.y - post.y) * Math.sin(angle);
      return { x: post.x + along * Math.cos(angle), y: post.y + along * Math.sin(angle) };
    }),
  };
}

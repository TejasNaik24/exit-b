import type { SampleId } from "../../samples";
import type { Point, SignReading } from "../schema";

/**
 * The part of each sample's photo that we keep, as shares of its height. The hotel and the apartments begin in the middle of a title.
 * The office has a company's logo at the bottom. A few rows more or less can change which walls our code finds in such a small photo,
 * so these were measured: with them, both ways out of the hotel and the apartments still end at their stairs.
 */
export const KEPT: Record<SampleId, { top: number; bottom: number }> = {
  hotel: { top: 0.052, bottom: 1 },
  apartments: { top: 0.015, bottom: 1 },
  office: { top: 0, bottom: 0.735 },
};

/** The first row of pixels we keep, and the one after the last. */
export const rowsOf = (id: SampleId, height: number) => ({ from: Math.round(height * KEPT[id].top), to: Math.round(height * KEPT[id].bottom) });

/** A reading of the whole photo, for the part that we keep. `height`: how high the whole photo is, in pixels. */
export function crop<T extends SignReading>(sign: T, id: SampleId, height: number): T {
  const { from, to } = rowsOf(id, height);
  const move = ([y, x]: Point): Point => [Math.round((((y / 1000) * height - from) / (to - from)) * 10000) / 10, x];
  const corners = sign.mapCorners;
  return {
    ...sign,
    mapCorners: corners && {
      topLeft: move(corners.topLeft),
      topRight: move(corners.topRight),
      bottomRight: move(corners.bottomRight),
      bottomLeft: move(corners.bottomLeft),
    },
    youAreHere: sign.youAreHere && move(sign.youAreHere),
    nodes: sign.nodes.map((node) => ({ ...node, point: move(node.point) })),
    doors: sign.doors.map((door) => ({ ...door, point: move(door.point) })),
  };
}

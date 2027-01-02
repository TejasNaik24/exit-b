import type { FloorExit, XY } from "./types";

/** An exit opens to the outside. It hangs on the right, seen by someone walking out. */
export const hingeOf = ({ at, angle, width }: Pick<FloorExit, "at" | "angle" | "width">): XY =>
  ({ x: at.x - Math.sin(angle) * (width / 2), y: at.y + Math.cos(angle) * (width / 2) });

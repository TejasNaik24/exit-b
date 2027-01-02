import type { Camera, Size, XY, XYZ } from "../floor/types";
import { part } from "./ease";

// The way the camera takes from above the building down into the hallway, and back up. `share` says how far it is.

/** Someone who stands in the building. `angle` is where they look, like on the floor: 0 is right, a quarter turn is down. */
export type Stand = { at: XY; angle: number; eye: number; pitch: number };

const LENS = (62 * Math.PI) / 180; // Over the full height, for someone who stands there.
const BEHIND = 3.4; // It comes down from a little behind the place.

/** Starts and ends very softly. */
const smooth = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

/** `middle` is where the hallway is on the screen, from 0 on the left to 1. So words can stand beside it. */
export function flyTo(above: Camera, { at, angle, eye, pitch }: Stand, share: number, { width, height }: Size, middle = 0.5): Camera {
  if (share <= 0) return above;
  const [over, down, turn, look, lens] = [[0, 0.72], [0, 1], [0.05, 0.8], [0.3, 1], [0.25, 1]].map(([from, to]) => smooth(part(share, from, to)));
  const mix = (p: number, q: number, t: number) => p + (q - p) * t;

  // Every second, it gets closer to the floor by the same share. So it doesn't crawl at the top or crash at the end.
  const high = eye * (above.position[1] / eye) ** (1 - down);
  const back = BEHIND * (1 - down) * 4;
  const place = { x: at.x - Math.cos(angle) * back, y: at.y - Math.sin(angle) * back };
  const position: XYZ = [mix(above.position[0], place.x, over), high, mix(above.position[2], place.y, over)];

  const from = { angle: Math.atan2(-above.back[2], -above.back[0]), pitch: -Math.asin(above.back[1]) };
  const around = Math.atan2(Math.sin(angle - from.angle), Math.cos(angle - from.angle));
  const aspect = width / height;
  // On a narrow screen it sees higher, so the hallway stays as wide.
  const wanted = aspect > 1.2 ? LENS : 2 * Math.atan((Math.tan(LENS / 2) * 1.2) / Math.max(0.75, aspect));
  return {
    ...axes(from.angle + around * turn, mix(from.pitch, pitch, look)),
    position,
    fov: 2 * Math.atan(mix(Math.tan(above.fov / 2), Math.tan(wanted / 2), lens)),
    offset: [mix(above.offset[0], (0.5 - middle) * width, lens), above.offset[1] * (1 - lens)],
  };
}

function axes(angle: number, pitch: number): Pick<Camera, "right" | "up" | "back"> {
  const back: XYZ = [-Math.cos(pitch) * Math.cos(angle), -Math.sin(pitch), -Math.cos(pitch) * Math.sin(angle)];
  const right: XYZ = [-Math.sin(angle), 0, Math.cos(angle)];
  const up: XYZ = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  return { right, up, back };
}

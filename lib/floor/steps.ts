import { floorAt, project } from "./camera";
import { distance, mix } from "./geometry";
import type { Camera, Line, Size, XY } from "./types";

// Point at a step of the directions, and its part of the way lights up. Point at the way, and you find the step.

const THERE = 6; // Floor units. "You're at the exit" is the last bit of the way.
const REACH = 16; // Pixels beside the middle of the line that still count, even if the line is thinner.

/** The part of the way that belongs to a step, as distances walked. */
export function stretchOf({ stretches, length }: Line, step: number): [from: number, to: number] {
  const [from, to] = stretches[step];
  if (to > from || step === 0) return [from, to];
  return [length - Math.min(THERE, (length - stretches[step - 1][0]) / 2), length];
}

/** The step whose part of the way is under the pointer. null beside the way. `half` is half the width it's drawn with, in floor units. */
export function stepAt(pixel: XY, line: Line, camera: Camera, screen: Size, half = 0): number | null {
  const seen = line.points.map(({ x, y }) => project(camera, [x, 0, y], screen));
  const under = floorAt(camera, pixel, screen);
  let nearest = Infinity;
  let along: number | null = null;
  for (let i = 1; i < seen.length; i++) {
    const [a, b] = [seen[i - 1], seen[i]];
    if (!a || !b) continue;
    const size = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const share = size === 0 ? 0 : Math.min(1, Math.max(0, ((pixel.x - a.x) * (b.x - a.x) + (pixel.y - a.y) * (b.y - a.y)) / size));
    const at = mix(a, b, share);
    const away = distance(pixel, at);
    const place = floorAt(camera, at, screen);
    const isOnIt = away < REACH || (under !== null && place !== null && distance(under, place) < half);
    if (!isOnIt || away >= nearest) continue;
    // What is further away looks shorter. So it's measured on the floor.
    const [from, to] = [line.walked[i - 1], line.walked[i]];
    nearest = away;
    along = place ? Math.min(to, from + distance(line.points[i - 1], place)) : from;
  }
  if (along === null) return null;
  const last = line.stretches.length - 1;
  if (along >= stretchOf(line, last)[0]) return last;
  return line.stretches.findIndex(([, to]) => along <= to);
}

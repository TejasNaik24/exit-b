import type { Plan } from "../motion/ways";
import type { Route } from "../sign/route";
import { distance, mix } from "./geometry";
import type { Line, XY } from "./types";

/** A door beside the hallway you walk along. */
export type PassedDoor = {
  side: "left" | "right";
  /** Where it is on this step, from 0 to 1. */
  share: number;
  /** Its room number, if the map has one. */
  label: string | null;
};

/** The doors a step counts, in the order you pass them. So "6 doors on your left" can be a picture. */
export function passedDoors({ sign, floor }: Pick<Plan, "sign" | "floor">, route: Route, line: Line | null, step: number): PassedDoor[] {
  const range = line?.stretches[step];
  if (!line || !range) return [];
  const [from, to] = range;
  return route.steps[step].passed
    .map(({ door, side }) => ({
      side,
      share: Math.min(1, Math.max(0, (walkedTo(floor.doors[door].at, line, from, to) - from) / Math.max(1e-6, to - from))),
      label: sign.doors[door].label,
    }))
    .sort((p, q) => p.share - q.share);
}

/** How far you have walked when you're next to a place, on this part of the line. */
function walkedTo(place: XY, { points, walked }: Line, from: number, to: number): number {
  let [nearest, at] = [Infinity, from];
  for (let i = 1; i < points.length; i++) {
    if (walked[i] <= from || walked[i - 1] >= to) continue;
    const [a, b] = [points[i - 1], points[i]];
    const length = distance(a, b);
    if (length < 1e-6) continue;
    const share = Math.min(1, Math.max(0, ((place.x - a.x) * (b.x - a.x) + (place.y - a.y) * (b.y - a.y)) / length ** 2));
    const away = distance(place, mix(a, b, share));
    if (away < nearest) [nearest, at] = [away, walked[i - 1] + (walked[i] - walked[i - 1]) * share];
  }
  return at;
}

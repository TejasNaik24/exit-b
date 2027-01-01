import type { Wave } from "../floor/types";
import { part, soft } from "./ease";
import { atRest, type Rest } from "./flip";
import type { Moment } from "./moment";

// From the flat photo to the finished floor, in one shot. All times are in milliseconds.

export const BUILD_MS = 2500;
const WAVE_MS = 1050;
export const SHOT_MS = 4000;

const LIFT = [0, 700];
const STRAIGHT = [350, 1300];
const TILT = [850, 2050];
const WALLS = [1450, 2500];
const LINES_FADE = [1700, 2400];
const COLOR_MS = 250; // An exit gets its color in this time, once the wave is there.

/** What the shot shows at the end. Without a dot there's no wave, and without a way out there's no line. */
export type Shot = { wave: Wave | null } & Pick<Rest, "way" | "exit" | "unusable">;

/** The shot after this much time. */
export function buildAt(ms: number, { wave, way, exit, unusable }: Shot): Moment {
  const end = atRest({ way, exit, blockage: null, closed: null, unusable });
  if (ms >= SHOT_MS) return end;

  const share = ([from, to]: number[]) => soft(part(ms, from, to));
  // The wave runs at one speed. Once it has found the exit, the line follows.
  const reach = wave?.reach ?? 0;
  const found = BUILD_MS + (exit && wave && reach > 0 ? (WAVE_MS * (wave.exits[exit] ?? 0)) / reach : WAVE_MS);
  const drawn = soft(part(ms, found + 50, SHOT_MS));
  const missing = (from: number) => 1 - soft(part(ms, from, from + COLOR_MS));
  const uncolored = {
    ...Object.fromEntries(Object.entries(wave?.exits ?? {}).map(([id, at]) => [id, missing(BUILD_MS + (reach > 0 ? (WAVE_MS * at) / reach : 0))])),
    ...Object.fromEntries((wave?.lost ?? []).map((id) => [id, missing(SHOT_MS - COLOR_MS)])),
  };
  return {
    drawn: 1 - share(LINES_FADE),
    you: 1,
    lift: share(LIFT),
    straight: share(STRAIGHT),
    tilt: share(TILT),
    walls: share(WALLS),
    wave: reach * part(ms, BUILD_MS, BUILD_MS + WAVE_MS),
    glow: part(ms, BUILD_MS, BUILD_MS + 120) * (1 - soft(part(ms, BUILD_MS + WAVE_MS, SHOT_MS))),
    ways: way && drawn > 0 ? [{ line: way, from: 0, to: drawn }] : [],
    blockages: [],
    closed: {},
    unusable: { ...uncolored, ...end.unusable }, // Nobody knows yet that it's a way out.
    light: exit ? { [exit]: soft(part(ms, found, found + 350)) } : {},
  };
}

/** Turns the floor back into the photo, with you and the way still drawn on it. 0 is the floor, 1 is the photo. */
export function foldAt(share: number, rest: Moment): Moment {
  const gone = (from: number, to: number) => 1 - soft(part(share, from, to));
  const walls = gone(0, 0.4);
  const blockages = rest.blockages.map(({ blockage, amount }) => ({ blockage, amount: amount * walls })).filter(({ amount }) => amount > 0);
  return { ...rest, blockages, walls, tilt: gone(0.15, 0.7), straight: gone(0.5, 0.9), lift: gone(0.7, 1) };
}

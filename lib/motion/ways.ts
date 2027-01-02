import { placeBlockage } from "../floor/blockage";
import { buildFloor } from "../floor/build";
import { pointAt, spotAt } from "../floor/doors";
import { fromLine } from "../floor/geometry";
import { drawLine } from "../floor/line";
import { plainNames } from "../floor/names";
import { move } from "../floor/straighten";
import type { Floor, Picture, Size, Wave } from "../floor/types";
import { spreadWave } from "../floor/wave";
import { findBackup } from "../sign/backup";
import { findRoute, type Route } from "../sign/route";
import type { Sign } from "../sign/schema";
import type { Rest } from "./flip";

const AT_CORNER = 0.001; // A share of the hallway.

/** Which of the four answers: the way out or the other one, with stairs or without. */
export type Wish = { isBlocked: boolean; noStairs: boolean };

/** What the words are about. That follows the wish a moment later, once you have seen why. `isClosed`: Exit A's sign shows it already. */
export type Says = Wish & { isClosed: boolean };

/** Exit A and Exit B, and what the floor shows for each. Null if the map shows no such way out. Without Exit A there's nothing to block, so `blocked` is the same as `normal`. */
export type Ways = { a: Route | null; b: Route | null; normal: Rest; blocked: Rest };

/** Both always come from `route.ts` and `backup.ts`, never from the drawing. */
export function waysOut(sign: Sign, size: Size, floor: Floor, noStairs: boolean): Ways {
  const a = findRoute(sign, size, { noStairs });
  const b = a && findBackup(sign, size, a, { noStairs });
  const exitA = a?.destination.id ?? null;
  const unusable = noStairs ? floor.exits.filter(({ isWayOut, needsStairs }) => isWayOut && needsStairs !== false).map(({ id }) => id) : [];
  const normal: Rest = { way: a && drawLine(a, floor), exit: exitA, blockage: null, closed: null, unusable };
  const blocked: Rest = a ? { way: b && drawLine(b, floor), exit: b?.destination.id ?? null, blockage: placeBlockage(a, b, floor), closed: exitA, unusable } : normal;
  return { a, b, normal, blocked };
}

/** Everything about one sign that the floor and the words need. It takes a few milliseconds. */
export type Plan = {
  /** With plain names, for the words. */
  sign: Sign;
  size: Size;
  floor: Floor;
  wave: Wave | null;
  ways: Ways;
  /** The same for someone who can't use stairs. */
  stepFree: Ways;
};

/** Someone who walks it may see the barrier at another place, and have a piece to go back. It's still the same answer. */
const isAbout = (p: Rest, q: Rest) => p.way === q.way && p.exit === q.exit && p.closed === q.closed && p.unusable === q.unusable;

/** Which of the four answers the floor shows. null for anything that isn't one of them. */
export function wishOf({ ways, stepFree }: Plan, shown: Rest): Wish | null {
  const found = [ways, stepFree].find(({ normal, blocked }) => isAbout(shown, normal) || isAbout(shown, blocked));
  return found ? { isBlocked: !isAbout(shown, found.normal), noStairs: found === stepFree } : null;
}

export function planOf({ sign: read, size, picture }: { sign: Sign; size: Size; picture: Picture | null }): Plan {
  const sign = plainNames(read);
  const floor = buildFloor(sign, size, picture);
  const shown = withPrintedDoors(sign, size, floor);
  return { sign, size, floor, wave: spreadWave(floor), ways: waysOut(shown, size, floor, false), stepFree: waysOut(shown, size, floor, true) };
}

/**
 * The same sign, with the doors where the printed wall has its gaps, as on the floor. Gemini only knows roughly where they are,
 * so it can see one a little behind you that is really ahead of you. Then the words would count one less than the floor shows.
 */
function withPrintedDoors(sign: Sign, size: Size, { straight, hallways, doors, seen }: Floor): Sign {
  const seenHallways = hallways.map(({ from, to }, i) => ({ from, to, a: seen.hallways[i][0], b: seen.hallways[i][1] }));
  return {
    ...sign,
    doors: sign.doors.map((door, i) => {
      if (!doors[i].isPrinted) return door;
      const spot = spotAt(doors[i].at, hallways, ({ a, b }) => Math.abs(Math.sin(Math.atan2(b.y - a.y, b.x - a.x) - doors[i].angle)) < 0.5);
      const { from, to } = hallways[spot.hallway];
      // It only moves along the hallway. If Gemini saw it in the middle, it may be one to go through, and doesn't count.
      const { right } = fromLine(seen.doors[i], seenHallways[spot.hallway]);
      // Its gap is in the side wall of this hallway. Right at the corner, that's still beside it and not past it.
      const share = Math.min(1 - AT_CORNER, Math.max(AT_CORNER, spot.share));
      const { x, y } = move(straight.toPhoto, pointAt({ ...spot, share, past: 0, right }, seenHallways));
      return { ...door, edge: [from, to], point: [(1000 * y) / size.height, (1000 * x) / size.width] };
    }),
  };
}

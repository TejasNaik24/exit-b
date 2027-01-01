import { placeBlockage } from "../floor/blockage";
import { buildFloor } from "../floor/build";
import { drawLine } from "../floor/line";
import { plainNames } from "../floor/names";
import type { Floor, Picture, Size, Wave } from "../floor/types";
import { spreadWave } from "../floor/wave";
import { findBackup } from "../sign/backup";
import { findRoute, type Route } from "../sign/route";
import type { Sign } from "../sign/schema";
import type { Rest } from "./flip";

/** Which of the four answers: the way out or the other one, with stairs or without. */
export type Wish = { isBlocked: boolean; noStairs: boolean };

/** What the words are about. That follows the wish a moment later, once you have seen why. `isClosed`: Exit A's sign shows it already. */
export type Says = Wish & { isClosed: boolean };

/** Exit A and Exit B, and what the floor shows for each. Null if the map shows no such way out. */
export type Ways = { a: Route | null; b: Route | null; normal: Rest; blocked: Rest };

/** Both always come from `route.ts` and `backup.ts`, never from the drawing. */
export function waysOut(sign: Sign, size: Size, floor: Floor, noStairs: boolean): Ways {
  const a = findRoute(sign, size, { noStairs });
  const b = a && findBackup(sign, size, a, { noStairs });
  const exitA = a?.destination.id ?? null;
  return {
    a,
    b,
    normal: { way: a && drawLine(a, floor), exit: exitA, blockage: null, closed: null },
    blocked: { way: b && drawLine(b, floor), exit: b?.destination.id ?? null, blockage: a && placeBlockage(a, b, floor), closed: exitA },
  };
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

export function planOf({ sign: read, size, picture }: { sign: Sign; size: Size; picture: Picture | null }): Plan {
  const sign = plainNames(read);
  const floor = buildFloor(sign, size, picture);
  return { sign, size, floor, wave: spreadWave(floor), ways: waysOut(sign, size, floor, false), stepFree: waysOut(sign, size, floor, true) };
}

import { type PassedDoor, passedDoors } from "./floor/passed";
import type { Line } from "./floor/types";
import type { Plan, Wish } from "./motion/ways";
import type { Route, Step } from "./sign/route";
import { bigWords, leadWords, moreWords } from "./words";

// The directions, ready to be shown. Plain and small, so they can come with a page before any floor is there.

export type Direction = {
  turn: Step["turn"];
  /** "Go left" */
  big: string;
  /** "Pass 6 doors on your left." Often empty. */
  more: string;
  /** "after 320": where to turn, if the last room before it has a number. */
  after: string | null;
  /** The doors it counts, in the order you pass them. */
  doors: PassedDoor[];
};

export type Directions = {
  letter: "A" | "B";
  /** What comes before them: "This way to Exit A." null if you're there already. */
  lead: string | null;
  steps: Direction[];
};

/** null: the map shows no way like that. Without an Exit A there's nothing to block. */
export function directionsOf(plan: Plan, { isBlocked, noStairs }: Wish): Directions | null {
  const ways = noStairs ? plan.stepFree : plan.ways;
  const isOther = isBlocked && ways.a !== null;
  const [route, { way }] = isOther ? [ways.b, ways.blocked] : [ways.a, ways.normal];
  if (!route) return null;
  return {
    letter: isOther ? "B" : "A",
    lead: leadWords(ways, isOther),
    steps: route.steps.map(({ turn, text }, i) => ({
      turn, big: bigWords(text), more: moreWords(text), after: afterRoom(plan, route, way, i), doors: passedDoors(plan, route, way, i),
    })),
  };
}

const ROOM = /^(?=.*\d)[\p{L}\d.-]{1,6}$/u; // "320" or "B12". A name would be too long, and nobody looks for it on a door.
const NEAR = 12; // Floor units. Further away, the number wouldn't help to find the turn.

/** "after 320", next to "Turn right". null where it could send someone into the wrong hallway, or where the map has no numbers. */
export function afterRoom(plan: Plan, route: Route, way: Line | null, step: number): string | null {
  const range = way?.stretches[step - 1];
  if (!range || route.steps[step].turn === "arrive") return null;
  const { left, right } = route.steps[step - 1].hallways;
  if (left + right > 0) return null; // People would take that one.
  const away = ({ share }: PassedDoor) => (1 - share) * (range[1] - range[0]);
  const last = passedDoors(plan, route, way, step - 1).findLast((door) => away(door) > plan.floor.halfWidth); // Right at the corner, nobody could tell if it's before or after it.
  const label = last?.label?.trim();
  return last && away(last) <= NEAR && label && ROOM.test(label) ? `after ${label}` : null;
}

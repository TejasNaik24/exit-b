import { type PassedDoor, passedDoors } from "./floor/passed";
import type { Plan, Wish } from "./motion/ways";
import type { Step } from "./sign/route";
import { bigWords, leadWords, moreWords } from "./words";

// The directions, ready to be shown. Plain and small, so they can come with a page before any floor is there.

export type Direction = {
  turn: Step["turn"];
  /** "Go left" */
  big: string;
  /** "Pass 6 doors on your left." Often empty. */
  more: string;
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
    steps: route.steps.map(({ turn, text }, i) => ({ turn, big: bigWords(text), more: moreWords(text), doors: passedDoors(plan, route, way, i) })),
  };
}

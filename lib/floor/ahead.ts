import type { Plan, Wish } from "../motion/ways";
import type { Step } from "../sign/route";
import { distance } from "./geometry";
import { alongLine } from "./line";
import { type PassedDoor, passedDoors } from "./passed";
import type { Floor, Line } from "./types";

/** What's at the end of this hallway: the way out, or a corner. */
export type Ahead = "exit" | "left" | "right" | "straight";
/** Hallways you don't take, that start at the same corner: on the other side, or straight on. */
export type Others = { isAcross: boolean; isStraight: boolean };

/** What someone has in front of them on one step. */
export type HallwayView = {
  doors: PassedDoor[];
  ahead: Ahead;
  others: Others;
  /** In floor units. */
  length: number;
  /** Where something blocks it, from 0 to 1. */
  blockedAt: number | null;
  /** You stand right in front of the exit. */
  isHere: boolean;
  hasStairs: boolean;
};

const SHORT = 2.5; // Half widths of a hallway. Anything shorter is a part of the corner itself.
const CORNER = 1.5; // Floor units before and after a corner. Far enough away to look straight on.
const LEAST = 8; // Floor units. A shorter hallway wouldn't look like one.

/** The view down the hallway of one step. null: the map shows no such way. `isBarred`: something blocks Exit A's way already, also while the words are still about it. */
export function aheadOf(plan: Plan, { isBlocked, noStairs }: Wish, step: number, isBarred = false): HallwayView | null {
  const ways = noStairs ? plan.stepFree : plan.ways;
  const isOther = isBlocked && ways.a !== null;
  const [route, { way }] = isOther ? [ways.b, ways.blocked] : [ways.a, ways.normal];
  if (!route?.steps[step]) return null;
  const [from, end] = way?.stretches[step] ?? [0, LEAST];
  // The way can go on to the stairs behind the exit's door. What you see from here ends at the door.
  const to = Math.min(end, way?.door ?? end);
  const long = Math.max(1e-6, to - from);
  const ahead = sideOf(route.steps[step + 1], way, to);
  const along = ((ways.blocked.blockage?.along ?? -1) - from) / long;
  return {
    doors: passedDoors(plan, route, way, step).map((door) => ({ ...door, share: Math.min(1, (door.share * (end - from)) / long) })),
    ahead,
    others: othersAt(plan.floor, way, to, ahead),
    length: Math.max(LEAST, to - from),
    blockedAt: isBarred && !isOther && along > 0 && along <= 1 ? along : null,
    isHere: route.steps[step].turn === "arrive",
    hasStairs: plan.floor.exits.find(({ id }) => id === route.destination.id)?.needsStairs === true,
  };
}

/** Which way a step turns. A way back begins with a corner too, and the line knows on which side it is. */
export function sideOf(step: Step | undefined, line: Line | null, at: number): Ahead {
  if (!step || step.turn === "arrive") return "exit";
  if (step.turn === "left" || step.turn === "keep-left") return "left";
  if (step.turn === "right" || step.turn === "keep-right") return "right";
  const over = step.turn === "around" && line ? Math.sin(alongLine(line, at + CORNER).angle - alongLine(line, at - CORNER).angle) : 0;
  return Math.abs(over) < 0.3 ? "straight" : over > 0 ? "right" : "left";
}

/** What else starts at the corner where this step ends. A hallway you don't take has to be in the picture too, or it shows a wall where there is none. */
function othersAt({ hallways, halfWidth }: Floor, line: Line | null, to: number, ahead: Ahead): Others {
  if (!line || (ahead !== "left" && ahead !== "right")) return { isAcross: false, isStraight: false };
  const { at } = alongLine(line, to);
  const { angle } = alongLine(line, to - CORNER);
  const turns = hallways.flatMap(({ a, b }) => {
    const [near, end] = distance(a, at) < distance(b, at) ? [a, b] : [b, a];
    return distance(near, at) < 2 * halfWidth && distance(near, end) > SHORT * halfWidth ? [Math.atan2(end.y - near.y, end.x - near.x) - angle] : [];
  });
  return { isAcross: turns.some((turn) => Math.sin(turn) * (ahead === "left" ? -1 : 1) < -0.7), isStraight: turns.some((turn) => Math.cos(turn) > 0.7) };
}

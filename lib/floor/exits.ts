import type { Plan, Says } from "../motion/ways";
import { lightFrom } from "./light";

/** Exit A or Exit B, for the buttons and for everything that turns toward it. */
export type ExitChoice = {
  letter: "A" | "B";
  id: string;
  /** Its own name on the sign, if that's short: "Stair 2". Mostly null. */
  name: string | null;
  needsStairs: boolean | null;
  /** The words are about this one right now. */
  isTaken: boolean;
  isClosed: boolean;
  /** Where it is, seen from the middle of the building. In radians, 0 is right, a quarter turn is down. */
  lightFrom: number;
};

/** One is missing if the map shows no such way out. */
export function exitChoices({ floor, ways, stepFree }: Plan, says: Says): ExitChoice[] {
  const { a, b } = says.noStairs ? stepFree : ways;
  return ([["A", a], ["B", b]] as const).flatMap(([letter, way]) => {
    const exit = floor.exits.find(({ id }) => id === way?.destination.id);
    if (!exit) return [];
    const { id, name, needsStairs } = exit;
    return [{ letter, id, name, needsStairs, isTaken: (letter === "B") === says.isBlocked, isClosed: letter === "A" && says.isClosed, lightFrom: lightFrom(floor, id) }];
  });
}

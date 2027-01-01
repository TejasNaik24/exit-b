import { type Directions, directionsOf } from "./directions";
import type { Plan, Wish } from "./motion/ways";
import type { countsOf } from "./reading/found";
import type { OpenMap } from "./reading/session";
import { countWords, doingWords, type Message, NOTICES, noWayOut, readingProblem, whereAreYou } from "./words";

// What a screen reader says by itself when something has changed. It only reads out new text, so each of these stays
// the same until there's real news. Not every door gets a word, and the directions come once, as a whole.

export function aloud(
  { by, stage, reading }: Pick<OpenMap, "by" | "stage" | "reading">,
  { counts, plan, says }: { counts: ReturnType<typeof countsOf>; plan: Plan | null; says: Wish },
): string {
  if (reading.error) return both(readingProblem(reading.error));
  if (stage === "reading") return `${doingWords({ by, ...reading })}.`;
  if (stage === "building" || !plan) {
    const found = listed(countWords(counts).map((each) => each.join(" ")));
    return `${found && `Found ${found}. `}Now the floor gets built.`;
  }
  return plan.floor.start ? directionsAloud(directionsOf(plan, says), says) : both(whereAreYou(false));
}

/** The whole way, or that there is none. */
export function directionsAloud(directions: Directions | null, wish: Wish): string {
  if (!directions) return both(noWayOut(wish));
  const { lead, steps } = directions;
  return [lead, steps.length > 1 && NOTICES.facing, ...steps.map(stepAloud)].filter(Boolean).join(" ");
}

/** "Turn right after 320. Pass 5 doors on your left." */
export const stepAloud = ({ big, after, more }: Pick<Directions["steps"][number], "big" | "after" | "more">) => `${[big, after].filter(Boolean).join(" ")}. ${more}`.trim();

const both = ({ title, text }: Message) => `${title} ${text}`;

/** "7 hallways, 26 doors and 2 exits" */
const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

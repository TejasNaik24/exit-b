import { signWords } from "./floor/names";
import type { Ways } from "./motion/ways";
import type { ReadErrorCode } from "./reading/events";
import type { Reading } from "./reading/found";
import type { OpenMap, Problem } from "./reading/session";

// What people read when things are different from usual, and small pieces of text that several screens need. All in one
// place, so they sound alike. The directions themselves come from `route.ts`.

/** What someone can do, the best first. again: with the same photo. photo: with another one. */
export type Help = "again" | "photo" | "samples";
export type Message = { title: string; text: string; help: Help[] };

export const NOTICES = {
  practice: "For practice, before you need it. In a real emergency, follow the alarms, signs and staff.",
  photo: "Your photo goes to Google Gemini, and Google may use it to improve its products. So keep people out of it. We don’t keep it.",
  facing: "Start facing the map on the wall.",
  slow: "Still working. This map takes longer than most.",
  flat: "This browser can’t show the floor in 3D, so here’s the map with your way drawn on it.",
  /** For screen readers. The way itself is in the directions. */
  keys: "The floor. Shift and the arrow keys turn it, plus and minus zoom, and zero goes back to the start.",
} as const;

/** The switch for someone who needs a way without them. */
export const CANT_USE_STAIRS = "I can’t use stairs";

/** Down in the hallway, and back up. */
export const WALK = {
  start: "Walk it",
  end: "See it from above",
  note: "Drawn from the map. The real hallway looks different.",
  /** For screen readers. */
  keys: "The hallway. The up and down arrow keys walk, and left and right go from step to step. Escape goes back up.",
  back: { big: "Go back", more: "To where you started." },
  on: "Keep going",
} as const;

/** The three steps from a photo to the floor. */
export const STEPS = ["Read the map", "Build the floor", "Find the ways out"] as const;

/** Above the photo while it's being read. Only what really happens: a saved reading asks nobody, and a photo on its way isn't being read yet. */
export function doingWords({ by, step, heading }: Pick<OpenMap, "by"> & Pick<Reading, "step" | "heading">): string {
  if (by !== "live") return "Gemini read this map earlier";
  return step === "sending" ? "Sending the photo" : (heading ? `Gemini: ${heading}` : "Gemini is looking at the map");
}

const READING: Record<ReadErrorCode, Message> = {
  daily_limit: { title: "Today’s free readings are used up.", text: "New ones come at midnight in California. The samples always work.", help: ["samples"] },
  busy: { title: "Gemini is busy right now.", text: "Too many people are asking it at once. Try again in a moment.", help: ["again", "samples"] },
  region: { title: "Live reading isn’t available in your region yet.", text: "You can still try everything with the samples.", help: ["samples"] },
  too_slow: { title: "Gemini took too long.", text: "It didn’t finish in time. Try again, or take a straighter, closer photo.", help: ["again", "photo", "samples"] },
  no_connection: { title: "The connection was lost.", text: "Check your internet, then try again.", help: ["again", "samples"] },
  not_a_map: { title: "This doesn’t look like an evacuation map.", text: "Stand right in front of the map on the wall, and get all of it into the photo.", help: ["photo", "samples"] },
  unusable: { title: "This reading doesn’t add up.", text: "Some hallways or exits don’t fit together, and a wrong way out is worse than none. Try again, or take a straighter photo.", help: ["again", "photo", "samples"] },
  photo_too_big: { title: "This photo is too big to send.", text: "Take a new one, or make this one smaller first.", help: ["photo", "samples"] },
  bad_photo: { title: "This photo couldn’t be opened.", text: "Try another one.", help: ["photo", "samples"] },
  server: { title: "Something went wrong on our side.", text: "Try again in a moment.", help: ["again", "samples"] },
};

export function readingProblem({ code, resetsAt }: { code: ReadErrorCode; resetsAt?: string }, now = new Date(), timeZone?: string): Message {
  const message = READING[code];
  if (code !== "daily_limit" || !resetsAt) return message;
  return { ...message, text: `New ones come ${backAt(resetsAt, now, timeZone)}, your time. The samples always work.` };
}

/** "tomorrow at 3:00 AM", on the visitor's own clock. Google starts counting again once a day, so it's never further away. */
export function backAt(iso: string, now = new Date(), timeZone?: string): string {
  const then = new Date(iso);
  const day = (date: Date) => date.toLocaleDateString("en-US", { timeZone });
  const time = then.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).replace(/\s/g, " "); // It has a special space in it.
  return `${day(then) === day(now) ? "today" : "tomorrow"} at ${time}`;
}

const PHOTO: Record<Problem, Message> = {
  heic: { title: "This browser can’t open HEIC photos.", text: "Open this page in Safari, or export the photo as JPEG.", help: ["photo", "samples"] },
  cant_open: { title: "This file can’t be opened as a photo.", text: "Use a JPEG or PNG.", help: ["photo", "samples"] },
  too_small: { title: "This photo is too small to read.", text: "Take a new one from closer up, or use the original file.", help: ["photo", "samples"] },
  only_a_link: { title: "That was only a link to a picture.", text: "Save the picture first, then drop it here.", help: ["photo", "samples"] },
  still_reading: { title: "Gemini is still reading this map.", text: "Cancel first, then open another one.", help: [] },
};

export const photoProblem = (problem: Problem): Message => PHOTO[problem];

/** In place of the next move, when the map shows no way out like that. Never a guess. */
export function noWayOut({ isBlocked, noStairs }: { isBlocked: boolean; noStairs: boolean }): Message {
  const title = `No ${isBlocked ? "other " : ""}way out ${noStairs ? "without stairs " : ""}on this map.`;
  const blocked = "Ask the staff what to do if this exit is blocked.";
  const none = "Look at the map on the wall again, or ask the staff.";
  return { title, text: noStairs ? "Ask the staff where to wait for help." : isBlocked ? blocked : none, help: [] };
}

/** On a map without a you-are-here mark. */
export const whereAreYou = (isTouch: boolean, isFlat = false): Message => ({
  title: "Where are you?",
  text: `This map has no mark for it. ${isFlat ? "Go back to the floor to show where you are." : isTouch ? "Tap where you are on the floor." : "Click where you are on the floor, or use the arrow keys and Enter."}`,
  help: [],
});

/** `route.ts` writes plain apostrophes. On the page they look like in a book. */
const curly = (text: string) => text.replaceAll("'", "’");
/** The big words of a step: "Go left". */
export const bigWords = (step: string) => curly(step.split(". ")[0].replace(/\.$/, ""));
/** What comes after them: "Pass 6 doors on your left." Often empty. */
export const moreWords = (step: string) => curly(step.split(". ").slice(1).join(". "));
/** The same without the doors, for where those are a picture: "Take the hallway next to this one." */
export const besidesDoors = (more: string) => more.replace(/\s*Pass [^.]*\.$/, "");

/** Next to the directions. After the way has changed, it says why. */
export const leadsTo = (letter: "A" | "B") => (letter === "A" ? "This way to Exit A." : "Exit A is blocked. This way to Exit B.");
/** The same for any way, also to a refuge area. null if there's nowhere to go: no such way, or you're there already. */
export function leadWords({ a, b }: Pick<Ways, "a" | "b">, isBlocked: boolean): string | null {
  const way = isBlocked ? b : a;
  if (!a || !way) return null;
  const name = ({ destination: { kind } }: typeof way, letter: "A" | "B") => signWords({ kind, name: null }, letter);
  const why = isBlocked ? `${name(a, "A")} is blocked.` : "";
  const isThere = way.steps.every(({ turn }) => turn === "arrive");
  return [why, isThere ? "" : `This way to ${inside(name(way, isBlocked ? "B" : "A"))}.`].join(" ").trim() || null;
}
/** In the middle of a sentence. Exit A keeps its big letter, like a name. */
const inside = (words: string) => words.replace(/^Refuge/, "refuge");

/** On the button that blocks the way, and opens it again. */
export const blockWords = (isBlocked: boolean, exitA = "Exit A") => (isBlocked ? `Open ${inside(exitA)} again` : "What if it’s blocked?");

/** On what opens the notes. */
export const unsureWords = (count: number) => `${count} ${count === 1 ? "thing" : "things"} Gemini wasn’t sure about`;

/** [7, "hallways"], [26, "doors"], [1, "exit"]. Only what has been found. */
export const countWords = (counts: { hallways: number; doors: number; exits: number }): [number, string][] =>
  ([["hallway", counts.hallways], ["door", counts.doors], ["exit", counts.exits]] as const)
    .filter(([, count]) => count > 0)
    .map(([thing, count]) => [count, count === 1 ? thing : `${thing}s`]);

/** "Step-free" only if the map is sure about it. */
export const stairsWords = (needsStairs: boolean | null) => (needsStairs === null ? "May have stairs" : needsStairs ? "Stairs" : "Step-free");

/** As it's printed, but a bare "4" or "3F" becomes "Floor 4" or "Floor 3F". */
export function floorName(label: string | null): string | null {
  const name = label?.trim();
  if (!name) return null;
  return /^(\d{1,3}\p{L}?|\p{L}\d{0,2})$/u.test(name) ? `Floor ${name}` : name;
}

/** "0:21" */
export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

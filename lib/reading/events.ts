import type { Sign, SignReading } from "../sign/schema";

// What the browser hears while a map is being read, one event per line. Used on both sides, so only types
// may come from the schema: the rest of it would bring zod into the browser.

export type ReadErrorCode =
  | "daily_limit"
  | "busy"
  | "region"
  | "too_slow"
  | "no_connection"
  | "not_a_map"
  | "unusable"
  | "photo_too_big"
  | "bad_photo"
  | "server";

/** One finished part of Gemini's answer. Broken ones are left out, so an `index` can be missing. */
export type Piece =
  | { type: "value"; key: string; value: unknown }
  | { type: "item"; list: string; index: number; value: unknown };

export type ReadEvent =
  /** The photo arrived, and Gemini is being asked. */
  | { type: "start" }
  /** `heading` is null if Gemini gave none, or one too long to show. */
  | { type: "thinking"; heading: string | null }
  | Piece
  /** The first answer was unusable and a second one is on its way. Clear the drawing. */
  | { type: "restart" }
  | { type: "ping" }
  | { type: "done"; sign: Sign }
  /** `resetsAt` comes with "daily_limit": when Google starts counting again, as an ISO time. */
  | { type: "error"; code: ReadErrorCode; resetsAt?: string };

/** The parts of a reading in the order Gemini writes them. */
export const SIGN_KEYS = [
  "isEvacuationMap",
  "floorLabel",
  "mapCorners",
  "youAreHere",
  "insideRoom",
  "nodes",
  "edges",
  "doors",
  "printedRoutes",
  "unsure",
] as const satisfies readonly (keyof SignReading)[];

/** The parts that are lists. They come item by item. */
export const SIGN_LISTS = [
  "nodes",
  "edges",
  "doors",
  "printedRoutes",
  "unsure",
] as const satisfies readonly (keyof SignReading)[];

/** In characters. Gemini's longer headings aren't shown. */
export const LONGEST_HEADING = 59;

export const thinkingEvent = (heading: string | null): ReadEvent => ({
  type: "thinking",
  heading: heading && heading.length <= LONGEST_HEADING ? heading : null,
});

/** How a reading ends once it has been checked. */
export const lastEvent = (sign: Sign): ReadEvent =>
  sign.isEvacuationMap ? { type: "done", sign } : { type: "error", code: "not_a_map" };

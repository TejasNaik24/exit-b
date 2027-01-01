import type { NodeKind, Point, Sign, SignReading } from "../sign/schema";
import type { ReadErrorCode, ReadEvent } from "./events";

// What Gemini has found so far, while it's still reading. This is only for drawing. Routes always come from the
// checked sign at the end.

/** Something to draw on the photo. `where` has the map's four corners, both ends of a hallway, or one point. */
export type Part = {
  key: string;
  kind: "map" | "you" | "hallway" | "door" | "point" | Exclude<NodeKind, "junction" | "corner" | "deadend">;
  where: Point[];
  /** What is printed there. */
  name: string | null;
};

export type Reading = {
  step: "sending" | "thinking" | "finding" | "done" | "error";
  /** What Gemini says it's thinking about. */
  heading: string | null;
  draft: Partial<SignReading>;
  /** `at` is when it gets drawn, in ms since the reading began. */
  parts: (Part & { at: number })[];
  /** The checked sign, once it's done. */
  sign: Sign | null;
  error: { code: ReadErrorCode; resetsAt?: string } | null;
};

export const nothingYet: Reading = { step: "sending", heading: null, draft: {}, parts: [], sign: null, error: null };

const GAP = 40; // ms between two parts, so you can see each one arrive.
const LONGEST_LAG = 2500; // ms. If a lot comes at once, it's drawn faster.
const PLAIN: ReadonlySet<NodeKind> = new Set(["junction", "corner", "deadend"]);

/** The reading after one more event, `now` ms after it began. */
export function take(reading: Reading, event: ReadEvent, now: number): Reading {
  switch (event.type) {
    case "start":
      return { ...reading, step: "thinking" };
    case "thinking":
      return { ...reading, heading: event.heading ?? reading.heading };
    case "value":
      return draw({ ...reading, step: "finding", draft: { ...reading.draft, [event.key]: event.value } }, now);
    case "item": {
      const list = ((reading.draft[event.list as keyof SignReading] as unknown[]) ?? []).slice(); // [...] would fill the holes.
      list[event.index] = event.value;
      return draw({ ...reading, step: "finding", draft: { ...reading.draft, [event.list]: list } }, now);
    }
    case "restart":
      return { ...nothingYet, step: "thinking" };
    case "done":
      return draw({ ...reading, step: "done", draft: event.sign, sign: event.sign }, now);
    case "error":
      return { ...reading, step: "error", error: { code: event.code, resetsAt: event.resetsAt } };
    case "ping":
      return reading;
  }
}

/** Everything that can be drawn already, in the order Gemini writes it. */
export function partsOf({ mapCorners, youAreHere, nodes, edges, doors }: Partial<SignReading>): Part[] {
  const parts: Part[] = [];
  const keys = new Map<string, number>();
  const add = (key: string, kind: Part["kind"], where: Point[], name: string | null = null) => {
    const count = keys.get(key) ?? 0;
    keys.set(key, count + 1);
    parts.push({ key: count ? `${key} ${count}` : key, kind, where, name });
  };
  if (mapCorners) add("map", "map", [mapCorners.topLeft, mapCorners.topRight, mapCorners.bottomRight, mapCorners.bottomLeft]);
  if (youAreHere) add("you", "you", [youAreHere]);
  const points = new Map<string, Point>();
  // A broken part is left out on the way, so these lists can have holes. forEach skips them.
  nodes?.forEach(({ id, kind, point, label }) => {
    points.set(id, point);
    add(`place ${id}`, PLAIN.has(kind) ? "point" : (kind as Part["kind"]), [point], label);
  });
  edges?.forEach(({ from, to }) => {
    const [a, b] = [points.get(from), points.get(to)];
    if (a && b) add(`hallway ${from} ${to}`, "hallway", [a, b]);
  });
  doors?.forEach(({ point, label }) => add(`door ${point}`, "door", [point], label));
  return parts;
}

/** Real numbers only: what has been found so far. */
export function countsOf(parts: Part[]) {
  const count = (kind: Part["kind"]) => parts.filter((part) => part.kind === kind).length;
  return { hallways: count("hallway"), doors: count("door"), exits: count("exit") };
}

/** The next moment when there's something new to see: another part, or another second on the clock. null once it's over. In ms since it began. */
export function nextChange(reading: Reading, now: number): number | null {
  const isOver = reading.step === "done" || reading.step === "error";
  const waiting = reading.parts.filter(({ at }) => at > now).map(({ at }) => at);
  if (isOver && waiting.length === 0) return null;
  return Math.min((Math.floor(now / 1000) + 1) * 1000, ...waiting);
}

/** When the last part gets drawn. The floor shouldn't start to build before that. */
export const drawnBy = ({ parts }: Reading) => Math.max(0, ...parts.map(({ at }) => at));

/** Gives every part its time. What is drawn already stays, and the rest waits in line. */
function draw(reading: Reading, now: number): Reading {
  const known = new Map(reading.parts.map(({ key, at }) => [key, at]));
  const parts = partsOf(reading.draft);
  const waiting = parts.filter(({ key }) => (known.get(key) ?? Infinity) > now);
  const last = Math.max(-Infinity, ...[...known.values()].filter((at) => at <= now));
  const gap = Math.min(GAP, LONGEST_LAG / Math.max(1, waiting.length));
  const first = Math.max(now, last + gap);
  const times = new Map(waiting.map(({ key }, i) => [key, first + i * gap]));
  return { ...reading, parts: parts.map((part) => ({ ...part, at: times.get(part.key) ?? known.get(part.key)! })) };
}

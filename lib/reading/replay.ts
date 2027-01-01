import type { Sign } from "../sign/schema";
import { lastEvent, SIGN_KEYS, SIGN_LISTS, thinkingEvent, type ReadEvent } from "./events";
import { nothingYet, type Reading, take } from "./found";
import { createPieceReader } from "./pieces";
import { LIVE_RHYTHM } from "./liveRhythm";
import { cut, type Rhythm, stretch } from "./rhythm";

type Options = {
  rhythm?: Rhythm;
  /** What Gemini thought about this very sign. Without them, the thinking has no words. */
  headings?: string[];
  /** False: the parts start right away and are spread evenly. */
  thinking?: boolean;
  /** Nothing until the end, then everything at once. */
  burst?: boolean;
};

/** Each `at` is in milliseconds. */
type Timetable = { at: number; event: ReadEvent }[];

/** Plays a checked reading with the events of a live one, without asking Gemini. An abort ends it at once. */
export async function* replay(sign: Sign, seconds: number, { signal, ...options }: Options & { signal?: AbortSignal } = {}): AsyncGenerator<ReadEvent> {
  const began = performance.now();
  for (const { at, event } of timetable(sign, seconds, options)) {
    // Counted from the start, so a page that was asleep catches up.
    await wait(began + at - performance.now(), signal);
    if (signal?.aborted) return;
    yield event;
  }
}

/** What has been found `ms` after the start. Time can also go back, for a page that follows the scroll position. */
export function readingAt(plan: Timetable, ms: number): Reading {
  return plan.reduce((reading, { at, event }) => (at <= ms ? take(reading, event, at) : reading), nothingYet);
}

/** Everything that happens in a reading, and when. */
export function timetable(sign: Sign, seconds: number, { rhythm: recorded = LIVE_RHYTHM, headings = [], thinking = true, burst = false }: Options = {}): Timetable {
  const rhythm = stretch(recorded, seconds);
  // The checked sign has its parts in another order, and two more that Gemini never wrote.
  const answer = JSON.stringify(Object.fromEntries(SIGN_KEYS.map((key) => [key, sign[key]])));
  const middle: Timetable = [];
  if (thinking) rhythm.thoughts.forEach(({ at }, i) => middle.push({ at, event: thinkingEvent(headings[i] ?? null) }));
  let now = 0;
  const read = createPieceReader(SIGN_LISTS, (event) => middle.push({ at: now, event }));
  for (const { at, text } of cut(answer, rhythm)) {
    now = at;
    read(text);
  }
  middle.sort((a, b) => a.at - b.at);
  if (!thinking) middle.forEach((each, i) => (each.at = i / middle.length));
  if (burst) middle.forEach((each) => (each.at = 1));
  const shares: Timetable = [{ at: 0, event: { type: "start" } }, ...middle, { at: 1, event: lastEvent(sign) }];
  return shares.map(({ at, event }) => ({ at: at * seconds * 1000, event }));
}

/** An abort ends it at once, too. */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}

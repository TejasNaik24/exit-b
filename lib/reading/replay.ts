import type { Sign } from "../sign/schema";
import { lastEvent, SIGN_KEYS, SIGN_LISTS, thinkingEvent, type ReadEvent } from "./events";
import { createPieceReader } from "./pieces";
import { ASSUMED_RHYTHM, cut, type Rhythm } from "./rhythm";

type Options = {
  signal?: AbortSignal;
  rhythm?: Rhythm;
  /** What Gemini thought about this very sign. Without them, the thinking has no words. */
  headings?: string[];
  /** False: the parts start right away and are spread evenly. */
  thinking?: boolean;
  /** Nothing until the end, then everything at once. */
  burst?: boolean;
};

/** Plays a checked reading with the events of a live one, without asking Gemini. An abort ends it at once. */
export async function* replay(sign: Sign, seconds: number, options: Options = {}): AsyncGenerator<ReadEvent> {
  const { signal } = options;
  const began = performance.now();
  for (const { at, event } of plan(sign, options)) {
    // Counted from the start, so a page that was asleep catches up.
    await wait(began + at * seconds * 1000 - performance.now(), signal);
    if (signal?.aborted) return;
    yield event;
  }
}

function plan(sign: Sign, { rhythm = ASSUMED_RHYTHM, headings = [], thinking = true, burst = false }: Options) {
  // The checked sign has its parts in another order, and two more that Gemini never wrote.
  const answer = JSON.stringify(Object.fromEntries(SIGN_KEYS.map((key) => [key, sign[key]])));
  const middle: { at: number; event: ReadEvent }[] = [];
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
  return [{ at: 0, event: { type: "start" } satisfies ReadEvent }, ...middle, { at: 1, event: lastEvent(sign) }];
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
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

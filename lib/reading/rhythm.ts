import { createHeadingReader, wordsIn, type GoogleEvent } from "./google";

/** One of Google's events, `at` ms after the request. Without the photo, IDs and signatures. */
export type Recorded = { at: number; event: unknown };

/** When things happen in a reading. Each `at` is a share of its total time. */
export type Rhythm = {
  /** `heading` is as Gemini wrote it, so it can be too long to show. Null if it isn't known. */
  thoughts: { at: number; heading: string | null }[];
  /** How much of the answer has arrived by then, as a share of all its characters. Any rest comes at the end. */
  text: [at: number, share: number][];
};

const WRITING_STARTS = 0.78;
const STEPS = 100;

/** A guess until the real recording exists: the long saved readings were about 78% thinking. */
export const ASSUMED_RHYTHM: Rhythm = {
  thoughts: [0.04, 0.17, 0.3, 0.43, 0.56, 0.69].map((at) => ({ at, heading: null })),
  text: Array.from({ length: STEPS }, (_, i) => [
    WRITING_STARTS + ((1 - WRITING_STARTS) * i) / STEPS,
    (i + 1) / STEPS,
  ]),
};

export function rhythmFrom(recording: Recorded[]): Rhythm {
  const total = recording.at(-1)?.at || 1;
  const thoughts: Rhythm["thoughts"] = [];
  const text: Rhythm["text"] = [];
  let at = 0;
  let length = 0;
  const think = createHeadingReader((heading) => thoughts.push({ at, heading }));
  for (const { at: ms, event } of recording) {
    at = ms / total;
    const words = wordsIn(event as GoogleEvent);
    if (words?.from === "thought") think(words.text);
    if (words?.from === "answer" && words.text) text.push([at, (length += words.text.length)]);
  }
  return { thoughts, text: text.map(([when, sofar]) => [when, sofar / length]) };
}

/** Cuts a text into the parts that would arrive in this rhythm. */
export function cut(text: string, { text: steps }: Rhythm): { at: number; text: string }[] {
  const parts: { at: number; text: string }[] = [];
  let end = 0;
  for (const [at, share] of [...steps, [1, 1]]) {
    const next = Math.round(share * text.length);
    if (next <= end) continue;
    parts.push({ at, text: text.slice(end, next) });
    end = next;
  }
  return parts;
}

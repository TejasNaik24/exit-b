import { createHeadingReader, wordsIn, type GoogleEvent } from "./google";

/** One of Google's events, `at` ms after the request. Without the photo, IDs and signatures. */
export type Recorded = { at: number; event: unknown };

/** When things happen in a reading. Each `at` is a share of its total time. */
export type Rhythm = {
  /** How long the reading took. */
  seconds: number;
  /** `heading` is as Gemini wrote it, so it can be too long to show. Null if it isn't known. */
  thoughts: { at: number; heading: string | null }[];
  /** How much of the answer has arrived by then, as a share of all its characters. Any rest comes at the end. */
  text: [at: number, share: number][];
};

export function rhythmFrom(recording: Recorded[]): Rhythm {
  const end = recording.at(-1)?.at ?? 0;
  const total = end || 1;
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
  return { seconds: end / 1000, thoughts, text: text.map(([when, sofar]) => [when, sofar / length]) };
}

/**
 * The same rhythm for a reading of another length. A longer one begins and ends like the recorded one, and only the wait in
 * between grows: writing the answer never takes more than a few seconds. A shorter one is the same, only faster.
 */
export function stretch({ seconds: recorded, thoughts, text }: Rhythm, seconds: number): Rhythm {
  const scale = Math.min(1, recorded / seconds);
  return {
    seconds,
    thoughts: thoughts.map(({ at, heading }) => ({ at: at * scale, heading })),
    text: text.map(([at, share]) => [1 - (1 - at) * scale, share]),
  };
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

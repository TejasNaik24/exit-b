import { LONGEST_HEADING } from "./events";
import { createHeadingReader, wordsIn, type GoogleEvent } from "./google";
import { createPieceReader } from "./pieces";
import type { Recorded } from "./rhythm";

// Saving what Google sends, so replays can keep its rhythm.

/** The only texts that may be kept. Everything else is left out, so an ID or a picture under a new name is too. */
const KEPT = new Set(["event_type", "type", "text", "status", "code", "model", "modality"]);
const PICTURE = /[A-Za-z0-9+/=_-]{100,}/g;

const leftOut = (text: string) => `(left out, ${text.length} characters)`;

/** One of Google's events without IDs, signatures and pictures. */
export function strip(value: unknown, key = ""): unknown {
  if (typeof value === "string") return KEPT.has(key) ? value.replace(PICTURE, leftOut) : leftOut(value);
  if (Array.isArray(value)) return value.map((each) => strip(each));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([name, each]) => [name, strip(each, name)]));
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Three answers about the stream: did the JSON come in pieces, did headings come, and when did it all start? */
export function describeRecording(recording: Recorded[]): string[] {
  const parts: { at: number; size: number }[] = [];
  const headings: string[] = [];
  let at = 0;
  let thought: number | undefined;
  let point: number | undefined;
  const read = createPieceReader(["nodes"], (piece) => {
    if (piece.type === "item") point ??= at;
  });
  const think = createHeadingReader((heading) => {
    const note = heading.length > LONGEST_HEADING ? ` (${heading.length} characters, too long to show)` : "";
    headings.push(`\n${seconds(at).padStart(9)}  ${heading}${note}`);
  });
  for (const each of recording) {
    at = each.at;
    const words = wordsIn(each.event as GoogleEvent);
    if (words?.from === "thought") {
      thought ??= at;
      think(words.text);
    } else if (words?.text) {
      parts.push({ at, size: words.text.length });
      read(words.text);
    }
  }

  const sizes = parts.map(({ size }) => size);
  const all = sizes.reduce((sum, size) => sum + size, 0);
  let pieces = "No, none came at all";
  if (parts.length === 1) pieces = `No, all ${all} characters came at once`;
  if (parts.length > 1) {
    const time = seconds(parts[parts.length - 1].at - parts[0].at);
    pieces = `Yes, ${parts.length} over ${time}: ${Math.min(...sizes)} to ${Math.max(...sizes)} characters each, ${all} in all`;
  }
  const times = (
    [
      ["thought", thought],
      ["text", parts[0]?.at],
      ["point of the map", point],
    ] as const
  ).map(([what, when]) => (when === undefined ? `no ${what}` : `first ${what} after ${seconds(when)}`));
  if (recording.length > 0) times.push(`the end after ${seconds(at)}`);
  const start = times.join(", ");
  return [
    `Did the JSON come in pieces? ${pieces}`,
    `Did headings come? ${headings.length > 0 ? `Yes, ${headings.length}:${headings.join("")}` : "No"}`,
    `When did it start? ${start[0].toUpperCase()}${start.slice(1)}`,
  ];
}

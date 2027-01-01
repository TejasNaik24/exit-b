import { BUILD_MS, SHOT_MS } from "./build";
import { part } from "./ease";

// The story on the landing page: from the photo on the wall to the way out, in four beats. The scroll position says
// where it is, so it goes both ways.

export type Story = {
  /** The beat that the words in the middle are about, from 0 to 3: the photo, reading, building, the way out. */
  beat: number;
  /** How much of what Gemini found is drawn on the photo, from 0 to 1. */
  found: number;
  /** Where it is in the shot from the photo to the floor, in ms. */
  ms: number;
};

const MOVE = [0.4, 0.95]; // On the way from one text to the next. Around each text it rests, so there's time to read.

/** Where a line is between the middles of the texts. 1.5 is halfway from the second to the third. */
export function placeIn(middles: number[], line: number): number {
  const next = middles.findIndex((middle) => middle > line);
  if (next < 0) return middles.length - 1;
  return next === 0 ? 0 : next - 1 + part(line, middles[next - 1], middles[next]);
}

/** What to show when this place is in the middle of the window. */
export function storyAt(place: number): Story {
  const moved = (beat: number) => part(place, beat - 1 + MOVE[0], beat - 1 + MOVE[1]);
  return { beat: Math.round(place), found: moved(1), ms: BUILD_MS * moved(2) + (SHOT_MS - BUILD_MS) * moved(3) };
}

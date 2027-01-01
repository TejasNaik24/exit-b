import { describe, expect, test } from "vitest";
import { BUILD_MS, SHOT_MS } from "./build";
import { placeIn, storyAt } from "./story";

describe("placeIn", () => {
  const middles = [400, 1300, 2500];

  test("is a whole number where a text is right in the middle, and runs evenly in between", () => {
    expect(middles.map((line) => placeIn(middles, line))).toEqual([0, 1, 2]);
    expect(placeIn(middles, 850)).toBeCloseTo(0.5, 9);
    expect(placeIn(middles, 1600)).toBeCloseTo(1.25, 9);
  });

  test("stays at the first and the last text outside of them", () => {
    expect(placeIn(middles, -5000)).toBe(0);
    expect(placeIn(middles, 9000)).toBe(2);
  });
});

describe("storyAt", () => {
  test("each beat is finished while its words are in the middle", () => {
    expect(storyAt(0)).toEqual({ beat: 0, found: 0, ms: 0 });
    expect(storyAt(1)).toEqual({ beat: 1, found: 1, ms: 0 });
    expect(storyAt(2)).toEqual({ beat: 2, found: 1, ms: BUILD_MS });
    expect(storyAt(3)).toEqual({ beat: 3, found: 1, ms: SHOT_MS });
  });

  test("it rests for a while around each text, so there's time to read", () => {
    for (const beat of [0, 1, 2]) {
      expect(storyAt(beat + 0.35)).toEqual(storyAt(beat));
      if (beat > 0) expect(storyAt(beat - 0.03)).toMatchObject({ found: storyAt(beat).found, ms: storyAt(beat).ms });
    }
  });

  test("only one thing moves at a time, always forward, and never in a jump", () => {
    let before = storyAt(0);
    for (let place = 0; place <= 3; place += 0.001) {
      const now = storyAt(place);
      const [found, ms] = [now.found - before.found, now.ms - before.ms];
      expect(Math.min(found, ms)).toBe(0);
      expect(found).toBeLessThan(0.01);
      expect(ms).toBeLessThan(10);
      before = now;
    }
  });
});

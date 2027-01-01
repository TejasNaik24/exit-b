import { describe, expect, test } from "vitest";
import { reading } from "../sign/fixtures/readings";
import { googleEvents } from "./fixtures/google";
import { ASSUMED_RHYTHM, cut, rhythmFrom, type Rhythm } from "./rhythm";

const text = JSON.stringify(reading("second/01").reading);

const recorded = (rhythm: Rhythm, seconds: number) =>
  googleEvents(text, { rhythm }).map(({ at, event }) => ({ at: at * seconds * 1000, event }));

describe("ASSUMED_RHYTHM", () => {
  const { thoughts, text: steps } = ASSUMED_RHYTHM;

  test("thinks first, then writes in many small pieces", () => {
    expect(thoughts.length).toBeGreaterThan(3);
    expect(thoughts.every(({ heading }) => heading === null)).toBe(true);
    expect(steps[0][0]).toBeCloseTo(0.78);
    expect(thoughts.every(({ at }) => at > 0 && at < steps[0][0])).toBe(true);
    expect(steps.length).toBeGreaterThan(50);
  });

  test("always moves forward, and ends with the whole text before the time is up", () => {
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i][0]).toBeGreaterThan(steps[i - 1][0]);
      expect(steps[i][1]).toBeGreaterThan(steps[i - 1][1]);
    }
    expect(steps.at(-1)![0]).toBeLessThan(1);
    expect(steps.at(-1)![1]).toBe(1);
  });
});

describe("cut", () => {
  test("gives the whole text, in order", () => {
    for (const rhythm of [ASSUMED_RHYTHM, { thoughts: [], text: [] }, { thoughts: [], text: [[0.2, 0.5]] }] satisfies Rhythm[]) {
      expect(cut(text, rhythm).map((part) => part.text).join("")).toBe(text);
    }
  });

  test("gives each part at its time, and what is left at the end", () => {
    expect(cut("abcdefgh", { thoughts: [], text: [[0.5, 0.25], [0.6, 0.26], [0.7, 0.75]] })).toEqual([
      { at: 0.5, text: "ab" },
      { at: 0.7, text: "cdef" },
      { at: 1, text: "gh" },
    ]);
  });
});

describe("rhythmFrom", () => {
  test("gets back the rhythm a recording was made with", () => {
    const made: Rhythm = {
      thoughts: [{ at: 0.1, heading: "Finding the marker" }, { at: 0.4, heading: "Tracing the hallways" }],
      text: [[0.6, 0.125], [0.7, 0.5], [0.75, 0.875], [0.9, 1]],
    };
    const found = rhythmFrom(recorded(made, 57));
    expect(found.thoughts.map(({ heading }) => heading)).toEqual(["Finding the marker", "Tracing the hallways"]);
    found.thoughts.forEach(({ at }, i) => expect(at).toBeCloseTo(made.thoughts[i].at));
    expect(found.text).toHaveLength(4);
    found.text.forEach(([at, share], i) => {
      expect(at).toBeCloseTo(made.text[i][0]);
      expect(share).toBeCloseTo(made.text[i][1], 2);
    });
    expect(found.text.at(-1)![1]).toBe(1);
  });

  test("a recording without headings has no thoughts to show", () => {
    const events = googleEvents(text, { headings: null }).map(({ at, event }) => ({ at: at * 1000, event }));
    expect(rhythmFrom(events).thoughts).toEqual([]);
  });

  test("an empty or broken recording doesn't throw", () => {
    expect(rhythmFrom([])).toEqual({ thoughts: [], text: [] });
    expect(rhythmFrom([{ at: 0, event: null }, { at: 0, event: "hm" }])).toEqual({ thoughts: [], text: [] });
  });
});

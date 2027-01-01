import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { reading } from "../sign/fixtures/readings";
import { findBackup } from "../sign/backup";
import { findRoute } from "../sign/route";
import { parseSign } from "../sign/schema";
import { googleEvents, SLOW_RHYTHM } from "./fixtures/google";
import { wordsIn, type GoogleEvent } from "./google";
import { LIVE_RHYTHM } from "./liveRhythm";
import { cut, type Recorded, rhythmFrom, stretch, type Rhythm } from "./rhythm";

const text = JSON.stringify(reading("second/01").reading);

const recorded = (rhythm: Rhythm, seconds: number) =>
  googleEvents(text, { rhythm }).map(({ at, event }) => ({ at: at * seconds * 1000, event }));

/** The real reading of the hotel from January 1, 2027. */
const recording = JSON.parse(readFileSync("lib/reading/fixtures/hotel-live.json", "utf8")) as Recorded[];

describe("the recording of a real reading", () => {
  test("holds no photo, no ID and no signature", () => {
    const check = (value: unknown, key = ""): void => {
      if (typeof value === "string") {
        if (["event_type", "type", "text", "status", "model", "modality"].includes(key)) expect(value).not.toMatch(/[A-Za-z0-9+/=_-]{60,}/);
        else expect(value).toMatch(/^\(left out, \d+ characters\)$/);
      } else if (value && typeof value === "object") Object.entries(value).forEach(([name, each]) => check(each, Number.isNaN(Number(name)) ? name : key));
    };
    expect(recording.length).toBeGreaterThan(50);
    recording.forEach(({ event }) => check(event));
  });

  test("is a good reading: it finds both stairs, which are equally far away", () => {
    const words = recording.map(({ event }) => wordsIn(event as GoogleEvent)).filter((each) => each?.from === "answer");
    const sign = parseSign(JSON.parse(words.map((each) => each!.text).join("")));
    const size = { width: 1600, height: 900 };
    const a = findRoute(sign, size)!;
    const turns = [a, findBackup(sign, size, a)!].map(({ steps }) => steps.map(({ turn }) => turn).join(" "));
    expect(turns.sort()).toEqual(["left right arrive", "right right right arrive"]);
  });
});

describe("LIVE_RHYTHM", () => {
  const { thoughts, text: steps, seconds } = LIVE_RHYTHM;

  test("is the rhythm of the recording", () => {
    const real = rhythmFrom(recording);
    expect(seconds).toBeCloseTo(real.seconds, 2);
    expect(thoughts).toEqual(real.thoughts.map(({ at, heading }) => ({ at: expect.closeTo(at, 3), heading })));
    expect(steps).toEqual(real.text.map(([at, share]) => [expect.closeTo(at, 3), expect.closeTo(share, 3)]));
  });

  test("never goes back, and ends with the whole text", () => {
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i][0]).toBeGreaterThanOrEqual(steps[i - 1][0]);
      expect(steps[i][1]).toBeGreaterThan(steps[i - 1][1]);
    }
    expect(steps.at(-1)![0]).toBeLessThanOrEqual(1);
    expect(steps.at(-1)![1]).toBe(1);
  });
});

describe("stretch", () => {
  const made: Rhythm = { seconds: 10, thoughts: [{ at: 0.5, heading: "Tracing the hallways" }], text: [[0.6, 0.5], [0.9, 1]] };

  test("a longer reading begins and ends like the recorded one, and only the wait in between grows", () => {
    const { seconds, thoughts, text } = stretch(made, 50);
    expect(seconds).toBe(50);
    expect(thoughts).toEqual([{ at: expect.closeTo(5 / 50), heading: "Tracing the hallways" }]); // still after 5 seconds
    expect(text).toEqual([[expect.closeTo(46 / 50), 0.5], [expect.closeTo(49 / 50), 1]]); // still 4 and 1 seconds before the end
  });

  test("a shorter one is the same, only faster", () => {
    expect(stretch(made, 4)).toEqual({ ...made, seconds: 4 });
    expect(stretch(made, 0)).toEqual({ ...made, seconds: 0 });
  });
});

describe("cut", () => {
  test("gives the whole text, in order", () => {
    for (const rhythm of [LIVE_RHYTHM, SLOW_RHYTHM, { seconds: 1, thoughts: [], text: [] }, { seconds: 1, thoughts: [], text: [[0.2, 0.5]] }] satisfies Rhythm[]) {
      expect(cut(text, rhythm).map((part) => part.text).join("")).toBe(text);
    }
  });

  test("gives each part at its time, and what is left at the end", () => {
    expect(cut("abcdefgh", { seconds: 1, thoughts: [], text: [[0.5, 0.25], [0.6, 0.26], [0.7, 0.75]] })).toEqual([
      { at: 0.5, text: "ab" },
      { at: 0.7, text: "cdef" },
      { at: 1, text: "gh" },
    ]);
  });
});

describe("rhythmFrom", () => {
  test("gets back the rhythm a recording was made with", () => {
    const made: Rhythm = {
      seconds: 57,
      thoughts: [{ at: 0.1, heading: "Finding the marker" }, { at: 0.4, heading: "Tracing the hallways" }],
      text: [[0.6, 0.125], [0.7, 0.5], [0.75, 0.875], [0.9, 1]],
    };
    const found = rhythmFrom(recorded(made, 57));
    expect(found.seconds).toBe(57);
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
    expect(rhythmFrom([])).toEqual({ seconds: 0, thoughts: [], text: [] });
    expect(rhythmFrom([{ at: 0, event: null }, { at: 0, event: "hm" }])).toEqual({ seconds: 0, thoughts: [], text: [] });
  });
});

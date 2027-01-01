import { describe, expect, test } from "vitest";
import { ALL, reading } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import type { ReadEvent } from "./events";
import { countsOf, drawnBy, nextChange, nothingYet, partsOf, type Reading, take } from "./found";
import { createPieceReader } from "./pieces";
import { SIGN_KEYS, SIGN_LISTS } from "./events";

const hotel = reading("second/01").sign;

/** The events of a reading, without waiting for them. */
function eventsOf(sign: Sign): ReadEvent[] {
  const events: ReadEvent[] = [{ type: "start" }, { type: "thinking", heading: "Finding the map" }];
  createPieceReader(SIGN_LISTS, (event) => events.push(event))(JSON.stringify(Object.fromEntries(SIGN_KEYS.map((key) => [key, sign[key]]))));
  return [...events, { type: "done", sign }];
}

/** Takes them one after another, `gap` ms apart. */
const play = (events: ReadEvent[], gap: number, after: (reading: Reading, now: number) => void = () => {}) =>
  events.reduce((reading, event, i) => {
    const next = take(reading, event, i * gap);
    after(next, i * gap);
    return next;
  }, nothingYet);

const timesOf = ({ parts }: Reading) => parts.map(({ at }) => at);

describe("take", () => {
  test("knows which step it's in", () => {
    expect(nothingYet.step).toBe("sending");
    const thinking = take(nothingYet, { type: "start" }, 0);
    expect(thinking.step).toBe("thinking");
    expect(take(thinking, { type: "value", key: "isEvacuationMap", value: true }, 5).step).toBe("finding");
    expect(take(thinking, { type: "done", sign: hotel }, 9)).toMatchObject({ step: "done", sign: hotel });
    expect(take(thinking, { type: "error", code: "busy" }, 9)).toMatchObject({ step: "error", error: { code: "busy" } });
  });

  test("keeps the last heading until a new one comes", () => {
    const events: ReadEvent[] = [{ type: "start" }, { type: "thinking", heading: "Tracing the hallways" }, { type: "thinking", heading: null }];
    expect(play(events, 10).heading).toBe("Tracing the hallways");
  });

  test.each(ALL)("$name: ends with exactly the parts of the checked sign", ({ sign }) => {
    const end = play(eventsOf(sign), 15);
    expect(end.parts.map(({ key }) => key)).toEqual(partsOf(sign).map(({ key }) => key));
    expect(new Set(end.parts.map(({ key }) => key)).size).toBe(end.parts.length);
  });

  test("draws one part after another, in the order they came", () => {
    const times = timesOf(play(eventsOf(hotel), 60));
    times.slice(1).forEach((at, i) => expect(at - times[i]).toBeGreaterThanOrEqual(39.9));
  });

  test("never falls more than 2.5 seconds behind, even if everything comes at once", () => {
    for (const { sign } of ALL) {
      const end = play(eventsOf(sign), 0);
      expect(drawnBy(end)).toBeLessThanOrEqual(2500);
      expect(timesOf(end)).toEqual([...timesOf(end)].sort((p, q) => p - q));
    }
  });

  test("what is drawn stays drawn, and what waits never moves back", () => {
    let before: Reading = nothingYet;
    play(eventsOf(hotel), 11, (reading, now) => {
      for (const { key, at } of before.parts) {
        const later = reading.parts.find((part) => part.key === key)!;
        if (at <= now) expect(later.at).toBe(at);
        else expect(later.at).toBeLessThanOrEqual(at + 1e-6);
      }
      before = reading;
    });
  });

  test("a second try starts with a clean photo", () => {
    const events = eventsOf(hotel);
    const half = play(events.slice(0, 30), 20);
    expect(half.parts.length).toBeGreaterThan(5);
    expect(take(half, { type: "restart" }, 900)).toEqual({ ...nothingYet, step: "thinking", heading: null });
  });

  test("a part the last check threw out disappears again", () => {
    const events = eventsOf(hotel).slice(0, -1);
    const sign = { ...hotel, doors: hotel.doors.slice(1) };
    const end = play([...events, { type: "done", sign }], 20);
    expect(countsOf(end.parts).doors).toBe(25);
  });

  test("goes on when a broken part was left out on the way", () => {
    const events = eventsOf(hotel).filter((event) => !(event.type === "item" && event.index === 1) && event.type !== "done");
    const end = play(events, 15);
    expect(countsOf(end.parts).doors).toBe(hotel.doors.length - 1);
    expect(end.parts.at(-1)!.key).toBe(partsOf(hotel).at(-1)!.key);
  });

  test("leaves out a hallway until both of its ends are there", () => {
    const events: ReadEvent[] = [
      { type: "start" },
      { type: "item", list: "nodes", index: 0, value: hotel.nodes[0] },
      { type: "item", list: "edges", index: 0, value: { from: hotel.nodes[0].id, to: "nowhere" } },
    ];
    expect(play(events, 10).parts.map(({ kind }) => kind)).toEqual(["exit"]);
  });
});

describe("countsOf", () => {
  test("says what was found on the hotel's map", () => {
    expect(countsOf(partsOf(hotel))).toEqual({ hallways: 7, doors: 26, exits: 2 });
  });

  test.each(ALL)("$name: only true numbers", ({ sign }) => {
    expect(countsOf(partsOf(sign))).toEqual({
      hallways: sign.edges.length,
      doors: sign.doors.length,
      exits: sign.nodes.filter(({ kind }) => kind === "exit").length,
    });
  });
});

describe("nextChange", () => {
  const thinking = take(nothingYet, { type: "start" }, 0);

  test("is the next second while there's nothing to draw", () => {
    expect([0, 1, 999, 1000, 20_400].map((now) => nextChange(thinking, now))).toEqual([1000, 1000, 1000, 2000, 21_000]);
  });

  test("is the next part when that comes earlier", () => {
    const found = play(eventsOf(hotel), 0);
    const [first, second] = timesOf(found);
    expect(nextChange(found, first - 1)).toBe(first);
    expect(nextChange(found, first)).toBe(second);
  });

  test("is nothing once it's over and everything is drawn", () => {
    const done = play(eventsOf(hotel), 5);
    expect(nextChange(done, drawnBy(done) - 1)).not.toBe(null);
    expect(nextChange(done, drawnBy(done))).toBe(null);
    expect(nextChange(take(thinking, { type: "error", code: "busy" }, 9), 10)).toBe(null);
  });
});

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ALL, reading } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import { SIGN_KEYS, SIGN_LISTS, type Piece, type ReadEvent } from "./events";
import { nothingYet, take } from "./found";
import { readingAt, replay, timetable } from "./replay";
import { SLOW_RHYTHM } from "./fixtures/google";
import { LIVE_RHYTHM } from "./liveRhythm";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const sign = reading("second/01").sign;
const isPiece = (event: ReadEvent): event is Piece => event.type === "value" || event.type === "item";

/** What has to be drawn, in the order Gemini writes it. */
const piecesOf = (from: Sign): Piece[] =>
  SIGN_KEYS.flatMap((key): Piece[] =>
    (SIGN_LISTS as readonly string[]).includes(key)
      ? (from[key] as unknown[]).map((value, index) => ({ type: "item", list: key, index, value }))
      : [{ type: "value", key, value: from[key] }],
  );

/** Plays to the end and notes when each event came, in seconds. */
async function play(...[from, seconds, options]: Parameters<typeof replay>) {
  const began = performance.now();
  const heard: { at: number; event: ReadEvent }[] = [];
  const done = (async () => {
    for await (const event of replay(from, seconds, options)) heard.push({ at: (performance.now() - began) / 1000, event });
  })();
  await vi.runAllTimersAsync();
  await done;
  return heard;
}

describe("replay", () => {
  test("gives every part of every sign, in Gemini's order, between start and done", async () => {
    for (const { sign: each } of ALL) {
      const events = (await play(each, 50)).map(({ event }) => event);
      expect(events[0]).toEqual({ type: "start" });
      expect(events.filter(isPiece)).toEqual(piecesOf(each));
      expect(events.at(-1)).toEqual({ type: "done", sign: each });
      expect(events.filter(({ type }) => type === "done" || type === "error")).toHaveLength(1);
    }
  });

  // In the real reading the one heading came after 5.6 of 10 seconds, and the answer in the last 3.6.
  test.each([
    [5, 2.8, 1.8],
    [10, 5.6, 3.6],
    [50, 5.6, 3.6],
    [120, 5.6, 3.6],
  ])("takes exactly %i seconds, in the rhythm of the real reading", async (seconds, thought, writing) => {
    const heard = await play(sign, seconds);
    expect(heard[0].at).toBe(0);
    expect(heard.at(-1)!.at).toBeCloseTo(seconds, 1);
    const first = heard.find(({ event }) => isPiece(event))!;
    expect(first.at).toBeCloseTo(seconds - writing, 0);
    const thoughts = heard.filter(({ event }) => event.type === "thinking");
    expect(thoughts.map(({ at }) => at)).toEqual([expect.closeTo(thought, 1)]);
    // The parts come one after another, not in one lump.
    const times = new Set(heard.filter(({ event }) => isPiece(event)).map(({ at }) => at));
    expect(times.size).toBeGreaterThan(20);
  });

  test("shows no heading, unless it's given one for this sign", async () => {
    const rhythm = { ...LIVE_RHYTHM, thoughts: [{ at: 0.1, heading: "From another sign" }, { at: 0.2, heading: null }, { at: 0.3, heading: null }] };
    const thinking = async (headings?: string[]) =>
      (await play(sign, 5, { rhythm, headings })).filter(({ event }) => event.type === "thinking").map(({ event }) => event);
    expect(await thinking()).toEqual(Array(3).fill({ type: "thinking", heading: null }));
    expect(await thinking(["x".repeat(59), "x".repeat(60)])).toEqual([
      { type: "thinking", heading: "x".repeat(59) },
      { type: "thinking", heading: null },
      { type: "thinking", heading: null },
    ]);
  });

  test("without thinking, the parts start right away and are spread evenly", async () => {
    const heard = await play(sign, 10, { thinking: false });
    const pieces = heard.filter(({ event }) => isPiece(event));
    expect(heard).toHaveLength(pieces.length + 2);
    expect(pieces.map(({ event }) => event)).toEqual(piecesOf(sign));
    pieces.forEach(({ at }, i) => expect(at).toBeCloseTo((10 * i) / pieces.length, 1));
    expect(heard.at(-1)!.at).toBeCloseTo(10, 1);
  });

  test("as a burst, nothing comes until the end, then everything", async () => {
    const heard = await play(sign, 50, { burst: true });
    expect(heard[0]).toEqual({ at: 0, event: { type: "start" } });
    expect(heard.slice(1).every(({ at }) => at === 50)).toBe(true);
    expect(heard.map(({ event }) => event).filter(isPiece)).toEqual(piecesOf(sign));
    expect(heard.at(-1)!.event.type).toBe("done");
  });

  test("a photo that isn't a map ends with that error, as in a live reading", async () => {
    const heard = await play({ ...sign, isEvacuationMap: false }, 5);
    expect(heard.at(-1)!.event).toEqual({ type: "error", code: "not_a_map" });
  });

  test("an abort ends it at once, without a last event", async () => {
    const stop = new AbortController();
    const removed = vi.spyOn(stop.signal, "removeEventListener");
    const added = vi.spyOn(stop.signal, "addEventListener");
    const types: string[] = [];
    let over = false;
    const done = (async () => {
      for await (const event of replay(sign, 50, { signal: stop.signal, rhythm: SLOW_RHYTHM })) types.push(event.type);
      over = true;
    })();
    await vi.advanceTimersByTimeAsync(20_000);
    const count = types.length;
    expect(count).toBeGreaterThan(1);
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(over).toBe(true);
    await done;
    expect(types).toHaveLength(count);
    expect(types).not.toContain("done");
    expect(types).not.toContain("error");
    expect(vi.getTimerCount()).toBe(0);
    expect(removed).toHaveBeenCalledTimes(added.mock.calls.length);
  });

  test("an abort from before the start gives nothing", async () => {
    expect(await play(sign, 50, { signal: AbortSignal.abort() })).toEqual([]);
  });

  test("catches up when the page was asleep", async () => {
    const events = replay(sign, 10);
    await events.next();
    const next = events.next(); // waits for the first thought
    vi.advanceTimersByTime(30_000);
    const types = [(await next).value.type];
    for await (const { type } of events) types.push(type); // No timer is left to run, so a wait would hang here.
    expect(types[0]).toBe("thinking");
    expect(types.at(-1)).toBe("done");
  });
});

describe("readingAt", () => {
  const plan = timetable(sign, 50);

  test("knows what has been found at any time, and forgets it again when time goes back", () => {
    expect(readingAt(plan, -1)).toEqual(nothingYet);
    expect(readingAt(plan, 20_000)).toMatchObject({ step: "thinking", parts: [] });
    const [early, late] = [readingAt(plan, 47_500), readingAt(plan, 49_000)];
    expect(early.step).toBe("finding");
    expect(late.parts.length).toBeGreaterThan(early.parts.length);
    expect(late.parts.slice(0, early.parts.length).map(({ key }) => key)).toEqual(early.parts.map(({ key }) => key));
    expect(readingAt(plan, 47_500)).toEqual(early);
    expect(readingAt(plan, 50_000)).toMatchObject({ step: "done", sign });
  });

  test("is the same as what a page sees that listens the whole time", async () => {
    let seen = nothingYet;
    for (const { at, event } of await play(sign, 50)) seen = take(seen, event, at * 1000);
    const known = readingAt(plan, Infinity);
    expect(known.parts.map(({ key }) => key)).toEqual(seen.parts.map(({ key }) => key));
    known.parts.forEach(({ at }, i) => expect(Math.abs(at - seen.parts[i].at)).toBeLessThan(60));
  });
});

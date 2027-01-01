import { describe, expect, test } from "vitest";
import { type SampleId, findSample } from "../samples";
import { addressOf, arrive } from "./address";
import { nothingYet } from "./found";
import type { OpenMap, SessionState } from "./session";

const state = (map: Partial<OpenMap> | null, more: Partial<SessionState> = {}): SessionState => ({
  map: map && { id: 1, sample: null, by: "saved", stage: "floor", photo: { src: "", size: { width: 1, height: 1 } }, reading: nothingYet, began: 0, lines: [], floor: null, ...map },
  isTaking: false, problem: null, ...more,
});
const sample = (id: SampleId) => findSample(id)!;
const asking = { by: "live", stage: "reading" } as const;

describe("arrive", () => {
  test("opens the sample in the address, once", () => {
    expect(arrive("hotel", state(null))).toBe("open");
    expect(arrive("hotel", state({ sample: sample("hotel") }))).toBe(null);
    expect(arrive("hotel", state({ sample: sample("office") }))).toBe("open");
    expect(arrive("hotel", state({ sample: null }))).toBe("open"); // Back from someone's own photo.
  });

  test("without a sample in the address, no sample stays open", () => {
    expect(arrive(null, state(null))).toBe(null);
    expect(arrive(null, state({ sample: sample("hotel") }))).toBe("close");
    expect(arrive(null, state({ sample: sample("hotel"), ...asking }))).toBe("close");
  });

  test("someone's own map has no address, so it stays", () => {
    expect(arrive(null, state({ sample: null }))).toBe(null);
    expect(arrive(null, state({ sample: null, ...asking }))).toBe(null);
  });

  test("a live reading isn't thrown away for a sample", () => {
    expect(arrive("hotel", state({ sample: null, ...asking }))).toBe("stay");
    expect(arrive("hotel", state({ sample: sample("hotel"), ...asking }))).toBe(null);
  });

  test("closing a sample doesn't lose the photo that is being opened", () => {
    expect(arrive(null, state({ sample: sample("hotel") }, { isTaking: true }))).toBe(null);
  });
});

test("the address of what's open", () => {
  expect(addressOf(state(null))).toBe("/map");
  expect(addressOf(state({ sample: null }))).toBe("/map");
  expect(addressOf(state({ sample: sample("office"), ...asking }))).toBe("/map?sample=office");
});

import { describe, expect, test } from "vitest";
import { reading } from "../sign/fixtures/readings";
import { googleEvents } from "./fixtures/google";
import { describeRecording, strip } from "./record";
import { cut, type Recorded, type Rhythm } from "./rhythm";

const text = JSON.stringify(reading("second/01").reading);
const recorded = (seconds: number, options: Parameters<typeof googleEvents>[1], answer = text): Recorded[] =>
  googleEvents(answer, options).map(({ at, event }) => ({ at: at * seconds * 1000, event: strip(event) }));

describe("strip", () => {
  test("leaves out IDs, signatures, messages and pictures", () => {
    const picture = "/9j/4AAQSkZJRgABAQAAAQABAAD".repeat(20);
    const event = {
      event_type: "step.start",
      event_id: "evt_123",
      index: 3,
      step: {
        type: "model_output",
        signature: "EpoGCpcGAXLI2nx",
        content: [{ type: "image", data: picture, mime_type: "image/jpeg" }, { type: "text", text: "{" }],
      },
      interaction: { id: "v1_abc", status: "completed", created: "2026-12-31T18:44:51Z", usage: { total_tokens: 346 } },
      error: { code: "too_many_requests", message: "Project 123456 is over its limit" },
    };
    expect(strip(event)).toEqual({
      event_type: "step.start",
      event_id: "(left out, 7 characters)",
      index: 3,
      step: {
        type: "model_output",
        signature: "(left out, 15 characters)",
        content: [
          { type: "image", data: `(left out, ${picture.length} characters)`, mime_type: "(left out, 10 characters)" },
          { type: "text", text: "{" },
        ],
      },
      interaction: {
        id: "(left out, 6 characters)",
        status: "completed",
        created: "(left out, 20 characters)",
        usage: { total_tokens: 346 },
      },
      error: { code: "too_many_requests", message: "(left out, 32 characters)" },
    });
  });

  test("leaves out picture data inside a text, and keeps the rest of it", () => {
    const picture = "iVBORw0KGgoAAAANSUhEUgAA".repeat(10);
    expect(strip({ text: `Here: ${picture}, and a word.` })).toEqual({ text: "Here: (left out, 240 characters), and a word." });
  });

  test("keeps every word of the answer and of the thoughts", () => {
    const words = (events: { event: unknown }[]) => JSON.stringify(events).match(/"text":"(?:[^"\\]|\\.)*"/g);
    const events = googleEvents(text);
    expect(words(events.map(({ event }) => ({ event: strip(event) })))).toEqual(words(events));
  });

  test("isn't confused by something that isn't an event", () => {
    expect(strip(null)).toBe(null);
    expect(strip("secret")).toBe("(left out, 6 characters)");
    expect(strip(undefined)).toBe(undefined);
  });
});

describe("describeRecording", () => {
  const rhythm: Rhythm = {
    seconds: 50,
    thoughts: [{ at: 0.1, heading: "Finding the marker" }, { at: 0.4, heading: "x".repeat(60) }],
    text: [[0.6, 0.25], [0.7, 0.5], [0.9, 1]],
  };

  test("answers the three questions", () => {
    const [pieces, headings, times] = describeRecording(recorded(50, { rhythm }));
    const [, small, big] = cut(text, rhythm).map((part) => part.text.length);
    expect(pieces).toBe(
      `Did the JSON come in pieces? Yes, 3 over 15.0 s: ${small} to ${big} characters each, ${text.length} in all`,
    );
    expect(headings).toBe(
      `Did headings come? Yes, 2:\n    5.0 s  Finding the marker\n   20.0 s  ${"x".repeat(60)} (60 characters, too long to show)`,
    );
    expect(times).toBe(
      "When did it start? First thought after 5.0 s, first text after 30.0 s, first point of the map after 30.0 s, the end after 50.0 s",
    );
  });

  test("says so when everything came at once, and without headings", () => {
    const [pieces, headings] = describeRecording(recorded(50, { headings: null, rhythm: { ...rhythm, text: [[0.9, 1]] } }));
    expect(pieces).toBe(`Did the JSON come in pieces? No, all ${text.length} characters came at once`);
    expect(headings).toBe("Did headings come? No");
  });

  test("says so when nothing came", () => {
    expect(describeRecording([])).toEqual([
      "Did the JSON come in pieces? No, none came at all",
      "Did headings come? No",
      "When did it start? No thought, no text, no point of the map",
    ]);
  });
});

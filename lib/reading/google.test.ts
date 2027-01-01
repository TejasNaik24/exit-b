import { describe, expect, test } from "vitest";
import { createHeadingReader, wordsIn, type GoogleEvent } from "./google";

const words = (event: unknown) => wordsIn(event as GoogleEvent);

describe("wordsIn", () => {
  test("finds the answer in step.start and in step.delta", () => {
    expect(
      words({
        event_type: "step.start",
        index: 1,
        step: { type: "model_output", content: [{ type: "text", text: '{"is' }, { type: "text", text: "Evac" }] },
      }),
    ).toEqual({ from: "answer", text: '{"isEvac' });
    expect(words({ event_type: "step.delta", index: 1, delta: { type: "text", text: "uation" } })).toEqual({
      from: "answer",
      text: "uation",
    });
  });

  test("finds the thoughts in step.start and in step.delta, each step on a new line", () => {
    expect(
      words({
        event_type: "step.start",
        index: 0,
        step: { type: "thought", signature: "", summary: [{ type: "text", text: "**One**\n\na" }, { type: "text", text: "**Two**" }] },
      }),
    ).toEqual({ from: "thought", text: "\n**One**\n\na\n**Two**" });
    expect(
      words({ event_type: "step.delta", index: 0, delta: { type: "thought_summary", content: { type: "text", text: "b" } } }),
    ).toEqual({ from: "thought", text: "b" });
  });

  test("a thought without a summary still counts as a thought", () => {
    expect(words({ event_type: "step.start", index: 0, step: { type: "thought" } })).toEqual({ from: "thought", text: "" });
  });

  test.each([
    { event_type: "interaction.created", interaction: { id: "v1_1", status: "in_progress" } },
    { event_type: "step.start", index: 1, step: { type: "model_output" } },
    { event_type: "step.start", index: 1, step: { type: "model_output", content: [{ type: "image", data: "abc" }] } },
    { event_type: "step.start", index: 1, step: { type: "google_search_call" } },
    { event_type: "step.start" },
    { event_type: "step.delta", index: 0, delta: { type: "thought_signature", signature: "abc" } },
    { event_type: "step.delta", index: 0, delta: { type: "text" } },
    { event_type: "step.delta", index: 0, delta: { type: "thought_summary", content: { type: "image", data: "abc" } } },
    { event_type: "step.delta", index: 0, delta: { type: "thought_summary" } },
    { event_type: "step.delta" },
    { event_type: "something.new" },
    "not even an object",
    null,
  ])("finds no words in %o", (event) => {
    expect(words(event)?.text ?? "").toBe("");
  });
});

describe("createHeadingReader", () => {
  function headings(...parts: string[]): string[] {
    const found: string[] = [];
    const more = createHeadingReader((heading) => found.push(heading));
    parts.forEach(more);
    return found;
  }

  const THOUGHTS = "**Finding the marker**\n\nThe red dot is **near** the bottom.\n\n**Tracing the hallways**\n\nThere are two.";

  test("finds the bold lines", () => {
    expect(headings(THOUGHTS)).toEqual(["Finding the marker", "Tracing the hallways"]);
  });

  test.each([1, 2, 3, 5, 11, 24])("finds the same ones when the text is cut every %i characters", (size) => {
    const parts = Array.from({ length: Math.ceil(THOUGHTS.length / size) }, (_, i) => THOUGHTS.slice(i * size, (i + 1) * size));
    expect(headings(...parts)).toEqual(["Finding the marker", "Tracing the hallways"]);
  });

  test("finds a heading right behind a summary that didn't end with a new line", () => {
    expect(headings("**One**\n\nThe exits are clear.", "**Two**\n\nNow the doors.", "**Thr", "ee**\n\nDone.")).toEqual(["One", "Two", "Three"]);
  });

  test("leaves bold words inside a sentence alone", () => {
    expect(headings("The door says ", "**Room 12**", " on it. ", "**Not** a heading.\n**Neither** is this")).toEqual([]);
  });

  test("says each heading once, not for every word after it", () => {
    expect(headings("**One**", "\n\n", "Some ", "words.", "\n**One**\n")).toEqual(["One"]);
  });

  test("finds nothing in plain thoughts", () => {
    expect(headings("I need to find the marker.", "", " ** ", "****\n", "**\n**")).toEqual([]);
  });
});

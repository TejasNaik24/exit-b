import { describe, expect, test } from "vitest";
import { reading, SAVED } from "../sign/fixtures/readings";
import { signSchema } from "../sign/schema";
import { SIGN_KEYS, SIGN_LISTS, type Piece } from "./events";
import { createPieceReader } from "./pieces";

const isList = (key: string) => (SIGN_LISTS as readonly string[]).includes(key);

/** What has to come out, worked out from the finished answer. */
function piecesOf(answer: object): Piece[] {
  return Object.entries(answer).flatMap(([key, value]): Piece[] =>
    isList(key)
      ? (value as unknown[]).map((each, index) => ({ type: "item", list: key, index, value: each }))
      : [{ type: "value", key, value }],
  );
}

function read(text: string, size = Infinity): Piece[] {
  const pieces: Piece[] = [];
  const more = createPieceReader(SIGN_LISTS, (piece) => pieces.push(piece));
  for (let at = 0; at < text.length; at += size) more(text.slice(at, at + size));
  return pieces;
}

describe("the keys of a reading", () => {
  test("are the schema's, in the same order", () => {
    expect(SIGN_KEYS).toEqual(Object.keys(signSchema.shape));
    const lists = Object.entries(signSchema.shape).filter(([, schema]) => schema.type === "array");
    expect(SIGN_LISTS).toEqual(lists.map(([key]) => key));
  });
});

describe("createPieceReader", () => {
  test.each([1, 2, 3, 7, 31, Infinity])("gives the same pieces of every saved reading, cut every %s characters", (size) => {
    for (const { reading: answer } of SAVED) {
      expect(read(JSON.stringify(answer), size)).toEqual(piecesOf(answer));
      expect(read(JSON.stringify(answer, null, 2), size)).toEqual(piecesOf(answer));
    }
  });

  test("hands out each piece the moment it's complete", () => {
    const answer = reading("second/01").reading;
    // The same text, built step by step, to know where each piece ends.
    let text = "{";
    const ends: number[] = [];
    for (const [key, value] of Object.entries(answer)) {
      text += `${text === "{" ? "" : ","}"${key}":`;
      if (isList(key)) {
        (value as unknown[]).forEach((each, index) => {
          text += `${index ? "," : "["}${JSON.stringify(each)}`;
          ends.push(text.length);
        });
        text += (value as unknown[]).length ? "]" : "[]";
      } else {
        text += JSON.stringify(value);
        // Only the comma after it shows that true, false, null or a number is over.
        ends.push(text.length + (value !== null && ["object", "string"].includes(typeof value) ? 0 : 1));
      }
    }
    text += "}";
    expect(text).toBe(JSON.stringify(answer));

    let count = 0;
    const more = createPieceReader(SIGN_LISTS, () => count++);
    for (let at = 0; at < text.length; at++) {
      more(text[at]);
      expect(count).toBe(ends.filter((end) => end <= at + 1).length);
    }
    expect(count).toBe(piecesOf(answer).length);
  });

  test("isn't confused by what stands inside strings", () => {
    const answer = {
      floorLabel: 'Floor "2", {B} [C]: \\',
      unsure: ["a, b", 'ends with a backslash \\', "]}", "", "非常口 🚪", "\u0007 tab\tand\nnew line"],
      nodes: [],
      youAreHere: [1.5e3, -0.25],
      doors: [{}, [], [[]], { a: [{ b: "}" }] }, null, 7, true],
      mapCorners: {},
      last: 12,
    };
    for (const text of [JSON.stringify(answer), JSON.stringify(answer, null, "\t").replaceAll("\n", "\r\n")]) {
      for (const size of [1, 2, 5, Infinity]) expect(read(text, size)).toEqual(piecesOf(answer));
    }
    expect(read('{"floorLabel":"\\u975e\\ud83d\\udeaa"}', 1)).toEqual([{ type: "value", key: "floorLabel", value: "非🚪" }]);
  });

  test.each([
    ["nothing", "", 0],
    ["a refusal in words", "I'm sorry, I can't read this photo.", 0],
    ["a list instead of an object", '[{"id":"J1"}]', 1],
    ["a number that is cut off", '{"floorLabel":null,"n":12', 1],
    ["an item that is cut off", '{"nodes":[{"id":"J1"},{"id":"J', 1],
    ["a broken item", '{"nodes":[{"id":"J1"},{"id":},{"id":"J3"}]}', 1],
    ["a broken value", '{"floorLabel":"2","mapCorners":{"topLeft":[1,},"nodes":[1]}', 1],
    ["brackets that don't match", '{"nodes":[{"id":"J1"}}]}}}]', 1],
    ["a new line inside a string", '{"floorLabel":"a\nb","nodes":[1]}', 0],
    ["a code fence", '```json\n{"nodes":[{"id":"J1"}]}\n```', 1],
    ["something after the end", '{"nodes":[{"id":"J1"}]} {"nodes":[{"id":"J2"}]}', 1],
  ])("never throws, and keeps what was complete: %s", (_name, text, count) => {
    for (const size of [1, 3, Infinity]) expect(read(text, size)).toHaveLength(count);
  });
});

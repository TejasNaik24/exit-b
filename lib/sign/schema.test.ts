import { describe, expect, test } from "vitest";
import { parseSign, SignFormatError, signJsonSchema } from "./schema";
import { testReading } from "./testFloor";

const floor = testReading();

describe("parseSign", () => {
  test("accepts a clean reading with no warnings", () => {
    expect(parseSign(floor)).toEqual({
      ...floor,
      warnings: [],
      dropped: { doors: 0, printedRoutes: [] },
    });
  });

  test("rejects a duplicate node ID and names it", () => {
    const nodes = [...floor.nodes, floor.nodes[0]];
    expect(() => parseSign({ ...floor, nodes })).toThrow(/duplicate.*"J1"/i);
  });

  test("rejects an edge that names an unknown node and names it", () => {
    const edges = [...floor.edges, { from: "J1", to: "X9" }];
    expect(() => parseSign({ ...floor, edges })).toThrow(/"X9"/);
  });

  test.each([["not an object", "hello"], ["no nodes", { ...floor, nodes: undefined }]])(
    "rejects a reading that can't be used: %s",
    (_name, json) => {
      expect(() => parseSign(json)).toThrow(SignFormatError);
    },
  );

  test("rejects a you-are-here point outside 0-1000", () => {
    expect(() => parseSign({ ...floor, youAreHere: [1001, 500] })).toThrow(/youAreHere/);
  });

  // Readings saved before the field existed don't have it.
  test.each([["missing", undefined], ["unreadable", "maybe"]])(
    "keeps a reading whose insideRoom is %s, as unknown",
    (_name, insideRoom) => {
      const sign = parseSign({ ...floor, insideRoom });
      expect(sign.insideRoom).toBeNull();
      expect(sign.nodes).toEqual(floor.nodes);
    },
  );

  test("drops an edge from a node to itself, with a warning", () => {
    const sign = parseSign({ ...floor, edges: [...floor.edges, { from: "J1", to: "J1" }] });
    expect(sign.edges).toEqual(floor.edges);
    expect(sign.warnings).toEqual([expect.stringContaining('"J1"')]);
  });

  test("drops a door with an unusable point and counts it", () => {
    const bad = { point: [1200, 5], label: "299", edge: ["J1", "J2"] };
    const sign = parseSign({ ...floor, doors: [bad, ...floor.doors] });
    expect(sign.doors).toEqual(floor.doors);
    expect(sign.dropped.doors).toBe(1);
    expect(sign.warnings).toEqual([expect.stringContaining("299")]);
  });

  test("keeps a door whose edge is missing, with a warning", () => {
    const sign = parseSign({ ...floor, doors: [{ point: [470, 450], label: "201" }] });
    expect(sign.doors).toEqual([{ point: [470, 450], label: "201", edge: null }]);
    expect(sign.dropped.doors).toBe(0);
    expect(sign.warnings).toEqual([expect.stringContaining("201")]);
  });

  test("keeps a door whose edge is not a hallway, with a warning", () => {
    const door = { point: [470, 450], label: "201", edge: ["J1", "B"] };
    const sign = parseSign({ ...floor, doors: [door] });
    expect(sign.doors).toEqual([door]);
    expect(sign.warnings).toEqual([expect.stringMatching(/201.*J1.*B/)]);
  });

  test("drops a printed route naming an unknown node and remembers its place", () => {
    const bad = { label: "primary", nodeIds: ["J1", "X9"] };
    const sign = parseSign({ ...floor, printedRoutes: [bad, floor.printedRoutes[1]] });
    expect(sign.printedRoutes).toEqual([floor.printedRoutes[1]]);
    expect(sign.dropped.printedRoutes).toEqual([0]);
    expect(sign.warnings).toEqual([expect.stringContaining('"X9"')]);
  });

  test("drops a printed route with fewer than 2 nodes", () => {
    const bad = { label: "secondary", nodeIds: ["J2"] };
    const sign = parseSign({ ...floor, printedRoutes: [floor.printedRoutes[0], bad] });
    expect(sign.printedRoutes).toEqual([floor.printedRoutes[0]]);
    expect(sign.dropped.printedRoutes).toEqual([1]);
    expect(sign.warnings).toHaveLength(1);
  });

  test("keeps a printed route with a gap, with a warning", () => {
    const gap = { label: "primary" as const, nodeIds: ["J1", "B"] };
    const sign = parseSign({ ...floor, printedRoutes: [gap] });
    expect(sign.printedRoutes).toEqual([gap]);
    expect(sign.warnings).toEqual([expect.stringMatching(/"J1".*"B"/)]);
  });

  test("keeps a printed route that stops short of a way out, with a warning", () => {
    const short = { label: "primary" as const, nodeIds: ["J1", "F"] };
    const sign = parseSign({ ...floor, printedRoutes: [short] });
    expect(sign.printedRoutes).toEqual([short]);
    expect(sign.warnings).toEqual([expect.stringMatching(/"F".*deadend/)]);
  });

  test("warns when stairs sit in the middle of a hallway, because no-stairs routes can't pass them", () => {
    const sign = parseSign({ ...floor, edges: [...floor.edges, { from: "A", to: "F" }] });
    expect(sign.warnings).toEqual([expect.stringMatching(/"A".*2 hallways/)]);
  });

  test("one bad door and one bad route don't cost the good ones", () => {
    const sign = parseSign({
      ...floor,
      doors: [...floor.doors, { label: "no point" }],
      printedRoutes: [...floor.printedRoutes, "nonsense"],
    });
    expect(sign.doors).toEqual(floor.doors);
    expect(sign.printedRoutes).toEqual(floor.printedRoutes);
    expect(sign.warnings).toHaveLength(2);
  });
});

describe("signJsonSchema", () => {
  // From the Gemini structured output docs. Anything else is ignored or refused.
  const SUPPORTED = new Set([
    "type", "title", "description", "properties", "required", "additionalProperties", "enum",
    "format", "minimum", "maximum", "items", "minItems", "maxItems", "anyOf",
  ]);

  function check(schema: unknown, path: string): void {
    if (typeof schema !== "object" || schema === null) return;
    const node = schema as Record<string, unknown>;
    for (const key of Object.keys(node)) {
      expect(SUPPORTED, `${path}.${key}`).toContain(key);
    }
    // Gemini ignores anyOf when type sits beside it.
    if (node.anyOf) expect(node.type, path).toBeUndefined();
    for (const [name, child] of Object.entries(node.properties ?? {})) check(child, `${path}.${name}`);
    for (const child of (node.anyOf as unknown[]) ?? []) check(child, `${path}|`);
    if (node.items) check(node.items, `${path}[]`);
  }

  test("uses only keywords Gemini supports", () => {
    check(signJsonSchema, "sign");
  });

  test("asks for every field, in the agreed order", () => {
    expect(signJsonSchema.required).toEqual([
      "isEvacuationMap", "floorLabel", "mapCorners", "youAreHere", "insideRoom", "nodes", "edges", "doors",
      "printedRoutes", "unsure",
    ]);
  });

  test("fixes a point at exactly two numbers from 0 to 1000", () => {
    const youAreHere = JSON.stringify(signJsonSchema.properties?.youAreHere);
    expect(youAreHere).toContain('"items":{"type":"number","minimum":0,"maximum":1000}');
    expect(youAreHere).toContain('"minItems":2');
    expect(youAreHere).toContain('"maxItems":2');
  });
});

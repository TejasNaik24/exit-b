import { describe, expect, test } from "vitest";
import { findRoute, START_ID } from "./route";
import type { Sign } from "./schema";
import { SIZE, testSign } from "./testFloor";

const floor = testSign();
const AT_J1 = { youAreHere: [510, 405] as [number, number] };
const NO_PRINTED = { printedRoutes: [] };

const extraNode = (node: Sign["nodes"][number], to: string) => ({
  nodes: [...floor.nodes, node],
  edges: [...floor.edges, { from: to, to: node.id }],
});

describe("choosing a route", () => {
  test("follows the first printed route", () => {
    const route = findRoute(floor, SIZE);
    expect(route).toMatchObject({ source: "printed", label: "primary", destination: { id: "A" } });
    expect(route?.nodeIds).toEqual([START_ID, "J1", "A"]);
  });

  test("takes the second printed route when the first is blocked", () => {
    const route = findRoute(floor, SIZE, { blockedEdges: [["J1", "A"]] });
    expect(route).toMatchObject({ source: "printed", label: "secondary", destination: { id: "B" } });
  });

  test("finds its own way when both printed routes are blocked", () => {
    const route = findRoute(floor, SIZE, { blockedEdges: [["A", "J1"], ["J2", "B"]] });
    expect(route).toMatchObject({ source: "computed", label: null, destination: { id: "C" } });
    expect(route?.nodeIds).toEqual([START_ID, "J1", "C"]);
  });

  test("avoids stairs when asked", () => {
    expect(findRoute(floor, SIZE, { noStairs: true })?.destination.id).toBe("C");
  });

  test("returns null when nothing is left", () => {
    const blockedEdges: [string, string][] = [["J1", "A"], ["J2", "B"], ["J1", "C"]];
    expect(findRoute(floor, SIZE, { blockedEdges })).toBeNull();
  });

  // C is 700 px away and B is 800 px. In raw 0-1000 units B would look closer.
  test("measures in pixels, not in 0-1000 units", () => {
    expect(findRoute(floor, SIZE, { ignorePrinted: true })?.destination.id).toBe("C");
  });

  test("returns null without a you-are-here point", () => {
    expect(findRoute(testSign({ youAreHere: null }), SIZE)).toBeNull();
  });

  test("returns null when the photo is not an evacuation map", () => {
    expect(findRoute(testSign({ isEvacuationMap: false }), SIZE)).toBeNull();
  });

  test("returns null when no hallways were read", () => {
    expect(findRoute(testSign({ edges: [], printedRoutes: [] }), SIZE)).toBeNull();
  });
});

describe("where a route may end", () => {
  test("skips a printed route that stops at a corner", () => {
    const sign = testSign({
      ...extraNode({ id: "K", point: [300, 700], kind: "corner", label: null, needsStairs: null }, "J2"),
      printedRoutes: [
        { label: "primary", nodeIds: ["J2", "K"] },
        { label: "secondary", nodeIds: ["J2", "B"] },
      ],
    });
    expect(findRoute(sign, SIZE)).toMatchObject({ label: "secondary", destination: { id: "B" } });
  });

  test("uses unmarked stairs only when a printed route ends there", () => {
    const stairs = extraNode(
      { id: "S", point: [450, 700], kind: "stairs", label: null, needsStairs: null },
      "J2",
    );
    const drawn = testSign({ ...stairs, printedRoutes: [{ label: null, nodeIds: ["J2", "S"] }] });
    const notDrawn = testSign({ ...stairs, ...NO_PRINTED });
    expect(findRoute(drawn, SIZE)?.destination.id).toBe("S");
    expect(findRoute(drawn, SIZE, { ignorePrinted: true })?.destination.id).toBe("S");
    expect(findRoute(notDrawn, SIZE)?.destination.id).toBe("C");
    expect(findRoute(drawn, SIZE, { noStairs: true })?.destination.id).toBe("C");
  });

  test("uses a refuge only when avoiding stairs", () => {
    const sign = testSign(
      extraNode({ id: "R", point: [400, 700], kind: "refuge", label: null, needsStairs: null }, "J2"),
    );
    expect(findRoute(sign, SIZE, { noStairs: true })?.destination.id).toBe("R");
    expect(findRoute(sign, SIZE, { ignorePrinted: true })?.destination.id).toBe("C");
  });

  test("refuses an exit that might need stairs when avoiding stairs", () => {
    const nodes = floor.nodes.map((n) => (n.id === "C" ? { ...n, needsStairs: null } : n));
    expect(findRoute(testSign({ nodes }), SIZE, { noStairs: true })).toBeNull();
  });

  test("never passes through stairs when avoiding stairs", () => {
    const sign = testSign({
      nodes: [
        ...floor.nodes.filter((n) => n.id !== "C"),
        { id: "S", point: [450, 700], kind: "stairs", label: null, needsStairs: null },
        { id: "D", point: [400, 700], kind: "exit", label: null, needsStairs: false },
      ],
      edges: [
        ...floor.edges.filter((e) => e.to !== "C"),
        { from: "J2", to: "S" },
        { from: "S", to: "D" },
      ],
    });
    expect(findRoute(sign, SIZE, { noStairs: true })).toBeNull();
    expect(findRoute(sign, SIZE, { ignorePrinted: true })?.destination.id).toBe("D");
  });

  test("never uses an elevator, even as a shortcut", () => {
    const sign = testSign({
      nodes: [
        ...floor.nodes,
        { id: "L", point: [450, 700], kind: "elevator", label: null, needsStairs: null },
        { id: "X", point: [400, 700], kind: "exit", label: null, needsStairs: false },
      ],
      edges: [...floor.edges, { from: "J2", to: "L" }, { from: "L", to: "X" }],
      printedRoutes: [{ label: "primary", nodeIds: ["J2", "L", "X"] }],
    });
    expect(findRoute(sign, SIZE)).toMatchObject({ source: "computed", destination: { id: "C" } });
  });
});

describe("printed routes", () => {
  test("ignores a block behind the person", () => {
    const sign = testSign({ printedRoutes: [{ label: "primary", nodeIds: ["F", "J1", "J2", "B"] }] });
    const route = findRoute(sign, SIZE, { blockedEdges: [["F", "J1"]] });
    expect(route).toMatchObject({ source: "printed", destination: { id: "B" } });
    expect(route?.nodeIds).toEqual([START_ID, "J2", "B"]);
  });

  test("ignores a gap behind the person", () => {
    const sign = testSign({
      printedRoutes: [{ label: "primary", nodeIds: ["A", "F", "J1", "J2", "B"] }],
    });
    expect(findRoute(sign, SIZE)).toMatchObject({ source: "printed", destination: { id: "B" } });
  });

  test("skips a route with a gap ahead", () => {
    const sign = testSign({
      printedRoutes: [
        { label: "primary", nodeIds: ["J1", "B"] },
        { label: "secondary", nodeIds: ["J2", "B"] },
      ],
    });
    expect(findRoute(sign, SIZE)?.label).toBe("secondary");
  });

  test("starts from the person's own node when they stand on the route", () => {
    const sign = testSign({
      ...AT_J1,
      printedRoutes: [{ label: "primary", nodeIds: ["F", "J1", "J2", "B"] }],
    });
    expect(findRoute(sign, SIZE)?.nodeIds).toEqual([START_ID, "J2", "B"]);
  });

  test("walks to a printed route that starts further away", () => {
    const sign = testSign({
      youAreHere: [700, 410],
      printedRoutes: [{ label: "primary", nodeIds: ["J2", "B"] }],
    });
    const route = findRoute(sign, SIZE);
    expect(route?.source).toBe("printed");
    expect(route?.nodeIds).toEqual([START_ID, "J1", "J2", "B"]);
  });
});

describe("blocked hallways", () => {
  test("START_ID means the node the person is standing at", () => {
    const sign = testSign(AT_J1);
    expect(findRoute(sign, SIZE, { ignorePrinted: true })?.destination.id).toBe("C");
    const blocked = findRoute(sign, SIZE, { ignorePrinted: true, blockedEdges: [[START_ID, "C"]] });
    expect(blocked?.destination.id).toBe("A");
  });

  test("START_ID blocks one side of the hallway the person is in", () => {
    const route = findRoute(floor, SIZE, { ignorePrinted: true, blockedEdges: [[START_ID, "J1"]] });
    expect(route?.nodeIds).toEqual([START_ID, "J2", "B"]);
  });

  // J2 leads back to J1 only through the blocked stretch, so A and C are out of reach.
  test("a block beside the person can't be walked around through itself", () => {
    const blockedEdges: [string, string][] = [[START_ID, "J1"], ["J2", "B"]];
    expect(findRoute(floor, SIZE, { blockedEdges })).toBeNull();
  });

  test("blocking the hallway the person is in blocks both ways", () => {
    expect(findRoute(floor, SIZE, { blockedEdges: [["J2", "J1"]] })).toBeNull();
  });

  test("one blocked hallway doesn't trap someone at a junction", () => {
    const route = findRoute(testSign(AT_J1), SIZE, { blockedEdges: [["J1", "J2"]] });
    expect(route?.destination.id).toBe("A");
  });

  test.each([
    ["two nodes with no hallway between them", ["J1", "B"]],
    ["an unknown node", ["J1", "X9"]],
    ["START_ID with a node that isn't next to it", [START_ID, "C"]],
  ] as [string, [string, string]][])("throws for %s", (_name, pair) => {
    expect(() => findRoute(floor, SIZE, { blockedEdges: [pair] })).toThrow(pair[1]);
  });

  test("any step of a returned route can be passed back as a block", () => {
    for (const sign of [floor, testSign(AT_J1)]) {
      const ids = findRoute(sign, SIZE)!.nodeIds;
      for (let i = 1; i < ids.length; i++) {
        const next = findRoute(sign, SIZE, { blockedEdges: [[ids[i - 1], ids[i]]] });
        expect(next?.destination.id).not.toBe("A");
      }
    }
  });
});

describe("directions", () => {
  test("counts doors and side hallways on each side", () => {
    expect(findRoute(floor, SIZE)?.text).toBe(
      "Go left. Pass 2 doors on your right and 1 side hallway on your left. " +
        "You're at the exit, Stair A. Take the stairs.",
    );
  });

  test("counts a side hallway once when the reading lists it twice", () => {
    const edges = [...floor.edges, { from: "F", to: "J1" }, { from: "J1", to: "F" }];
    expect(findRoute(testSign({ edges }), SIZE)?.steps[0].hallways).toEqual({ left: 1, right: 0 });
  });

  test("a mirrored floor gives mirrored directions", () => {
    const flip = ([y, x]: [number, number]): [number, number] => [y, 1000 - x];
    const mirrored = testSign({
      youAreHere: flip(floor.youAreHere!),
      nodes: floor.nodes.map((node) => ({ ...node, point: flip(node.point) })),
      doors: floor.doors.map((door) => ({ ...door, point: flip(door.point) })),
    });
    expect(findRoute(mirrored, SIZE)?.text).toMatch(
      /^Go right\. Pass 2 doors on your left and 1 side hallway on your right\./,
    );
  });

  test("doesn't count doors behind the person", () => {
    const route = findRoute(floor, SIZE, { blockedEdges: [["J1", "A"]] });
    expect(route?.text).toBe("Go right. You're at the exit, Stair B. Take the stairs.");
  });

  test("says when to turn", () => {
    expect(findRoute(floor, SIZE, { noStairs: true })?.text).toBe(
      "Go left. Pass 2 doors on your right. Turn right. You're at the exit, Ramp.",
    );
  });

  test("treats the top of the map as straight ahead", () => {
    const route = findRoute(testSign(AT_J1), SIZE, { ignorePrinted: true });
    expect(route?.text).toMatch(/^Go straight ahead\./);
  });

  test("turns the person around when the way out is behind them", () => {
    const nodes = floor.nodes.map((n) => (n.id === "F" ? { ...n, kind: "exit" as const } : n));
    const route = findRoute(testSign({ ...AT_J1, nodes }), SIZE, { ignorePrinted: true });
    expect(route?.text).toMatch(/^Turn around/);
  });

  test("says so when the person is already at the exit", () => {
    const route = findRoute(testSign({ youAreHere: [105, 402], ...NO_PRINTED }), SIZE);
    expect(route?.nodeIds).toEqual([START_ID]);
    expect(route?.destination.id).toBe("C");
    expect(route?.text).toBe("You're at the exit, Ramp.");
  });

  test.each([
    ["missing", null],
    ["not a hallway", ["J1", "B"]],
    ["a real hallway the door isn't beside", ["J1", "F"]],
  ] as [string, [string, string] | null][])(
    "places a door by position when its hallway is %s",
    (_name, edge) => {
      const doors = [{ point: [470, 450] as [number, number], label: null, edge }, floor.doors[1]];
      expect(findRoute(testSign({ doors }), SIZE)?.steps[0].doors).toEqual({ left: 0, right: 2 });
    },
  );

  test("gives no door number for a stretch with a door on the centre line", () => {
    const doors = [...floor.doors, { point: [501, 480] as [number, number], label: null, edge: null }];
    const route = findRoute(testSign({ doors }), SIZE);
    expect(route?.steps[0].doors).toBeNull();
    expect(route?.text).toMatch(/^Go left\. Pass 1 side hallway on your left\./);
  });

  test("a door on the centre line elsewhere doesn't matter", () => {
    const doors = [...floor.doors, { point: [501, 850] as [number, number], label: null, edge: null }];
    expect(findRoute(testSign({ doors }), SIZE)?.steps[0].doors).toEqual({ left: 0, right: 2 });
  });

  test("gives no door numbers at all when a door was dropped", () => {
    const route = findRoute(testSign({ dropped: { doors: 1, printedRoutes: [] } }), SIZE);
    expect(route?.steps.every((step) => step.doors === null)).toBe(true);
    expect(route?.text).not.toMatch(/door/);
  });
});

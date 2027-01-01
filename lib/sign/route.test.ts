import { describe, expect, test } from "vitest";
import { findRoute, START_ID } from "./route";
import type { Sign } from "./schema";
import { SIZE, testSign } from "./testFloor";

const floor = testSign();
const AT_J1 = { youAreHere: [510, 405] as [number, number] };
const NO_PRINTED = { printedRoutes: [] };
const ONLY_B: [string, string][] = [["J1", "A"], ["J1", "C"]];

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
    expect(findRoute(sign, SIZE, { blockedEdges: ONLY_B })?.nodeIds).toEqual([START_ID, "J2", "B"]);
  });

  test("walks to a printed route that starts further away", () => {
    const sign = testSign({
      youAreHere: [700, 410],
      printedRoutes: [{ label: "primary", nodeIds: ["J2", "B"] }],
    });
    const route = findRoute(sign, SIZE, { blockedEdges: ONLY_B });
    expect(route?.source).toBe("printed");
    expect(route?.nodeIds).toEqual([START_ID, "J1", "J2", "B"]);
  });

  describe("longer than they need to be", () => {
    // From J1, C is 400 px away, A is 600 px and B is 1100 px.
    const drawnTo = (...exits: string[]) =>
      testSign({
        ...AT_J1,
        printedRoutes: exits.map((id) => ({ label: null, nodeIds: id === "B" ? ["J1", "J2", "B"] : ["J1", id] })),
      });

    test("are followed up to 1.5 times the shortest way out", () => {
      expect(findRoute(drawnTo("A"), SIZE)).toMatchObject({ source: "printed", destination: { id: "A" } });
    });

    test("are passed over for the shortest way out beyond that", () => {
      expect(findRoute(drawnTo("B"), SIZE)).toMatchObject({ source: "computed", label: null, destination: { id: "C" } });
    });

    test("don't stop the next printed route from being followed", () => {
      expect(findRoute(drawnTo("B", "A"), SIZE)).toMatchObject({ source: "printed", destination: { id: "A" } });
    });

    test("are followed after all when the shorter ways are closed", () => {
      const route = findRoute(drawnTo("B"), SIZE, { blockedEdges: ONLY_B });
      expect(route).toMatchObject({ source: "printed", destination: { id: "B" } });
    });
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
      "Go left. Pass 2 doors on your right, 1 side hallway on your left and 1 side hallway on your right. " +
        "You're at the exit, Stair A. Take the stairs.",
    );
  });

  test("counts a side hallway once when the reading lists it twice", () => {
    const edges = [...floor.edges, { from: "F", to: "J1" }, { from: "J1", to: "F" }];
    expect(findRoute(testSign({ edges }), SIZE)?.steps[0].hallways).toEqual({ left: 1, right: 1 });
  });

  test("a mirrored floor gives mirrored directions", () => {
    const flip = ([y, x]: [number, number]): [number, number] => [y, 1000 - x];
    const mirrored = testSign({
      youAreHere: flip(floor.youAreHere!),
      nodes: floor.nodes.map((node) => ({ ...node, point: flip(node.point) })),
      doors: floor.doors.map((door) => ({ ...door, point: flip(door.point) })),
    });
    expect(findRoute(mirrored, SIZE)?.text).toMatch(
      /^Go right\. Pass 2 doors on your left, 1 side hallway on your left and 1 side hallway on your right\./,
    );
  });

  test("doesn't count doors behind the person", () => {
    const route = findRoute(floor, SIZE, { blockedEdges: [["J1", "A"]] });
    expect(route?.text).toBe("Go right. You're at the exit, Stair B. Take the stairs.");
  });

  // Sign 10 has five doors behind its exit. They're the entrance itself.
  test("doesn't count doors behind the exit", () => {
    const door = (x: number) => ({ point: [470, x] as [number, number], label: null, edge: ["J1", "A"] as [string, string] });
    expect(findRoute(testSign({ doors: [...floor.doors, door(60), door(90)] }), SIZE)?.steps[0].doors).toEqual({ left: 0, right: 2 });
    expect(findRoute(testSign({ doors: [...floor.doors, door(60), door(110)] }), SIZE)?.steps[0].doors).toEqual({ left: 0, right: 3 });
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
    expect(route?.nodeIds).toEqual([START_ID, "C"]);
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
    expect(route?.text).toMatch(/^Go left\. Pass 1 side hallway on your left and 1 side hallway on your right\./);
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

type Kind = Sign["nodes"][number]["kind"];
type PrintedRoutes = Sign["printedRoutes"];

// A floor from short lists: nodes as [id, y, x, kind, needsStairs], hallways as "from-to".
function floorOf(
  youAreHere: [number, number],
  nodes: [string, number, number, Kind, (boolean | null)?][],
  edges: string[],
  changes: Partial<Sign> = {},
): Sign {
  return testSign({
    youAreHere,
    nodes: nodes.map(([id, y, x, kind, needsStairs = null]) => ({ id, point: [y, x], kind, label: null, needsStairs })),
    edges: edges.map((edge) => ({ from: edge.split("-")[0], to: edge.split("-")[1] })),
    doors: [],
    printedRoutes: [],
    ...changes,
  });
}

describe("standing beside an exit", () => {
  const besideA = testSign({ youAreHere: [500, 105] });

  test("goes to it, and gives a pair that can be blocked", () => {
    const route = findRoute(besideA, SIZE);
    expect(route?.nodeIds).toEqual([START_ID, "A"]);
    expect(route?.text).toBe("You're at the exit, Stair A. Take the stairs.");
  });

  test("is never sent to it once it's blocked", () => {
    expect(findRoute(besideA, SIZE, { blockedEdges: [[START_ID, "A"]] })?.destination.id).toBe("C");
    expect(findRoute(besideA, SIZE, { blockedEdges: [["J1", "A"]] })).toBeNull();
  });

  test("is sent the other way when a blocked stair door opens off the hallway", () => {
    const sign = floorOf(
      [470, 500],
      [["J0", 500, 200, "deadend"], ["J1", 500, 505, "junction"], ["S", 460, 505, "exit", true], ["X", 500, 900, "exit", true]],
      ["J0-J1", "J1-X", "J1-S"],
    );
    expect(findRoute(sign, SIZE)?.destination.id).toBe("S");
    expect(findRoute(sign, SIZE, { blockedEdges: [["J1", "S"]] })?.destination.id).toBe("X");
  });
});

describe("standing at something in the middle of a hallway", () => {
  // West is a dead end or a stair exit, east is a step-free exit, and the person is right at M.
  const at = (kind: Kind, needsStairs: boolean | null = null, changes: Partial<Sign> = {}) =>
    floorOf(
      [495, 498],
      [["W", 500, 200, "deadend"], ["M", 500, 500, kind, needsStairs], ["X", 500, 900, "exit", false]],
      ["W-M", "M-X"],
      changes,
    );

  test("can leave an elevator in either direction", () => {
    expect(findRoute(at("elevator"), SIZE)).toMatchObject({ nodeIds: [START_ID, "X"], text: "Go right. You're at the exit." });
    expect(findRoute(at("elevator"), SIZE, { blockedEdges: [[START_ID, "X"]] })).toBeNull();
  });

  test("can leave the stairs in either direction without using them", () => {
    expect(findRoute(at("stairs"), SIZE, { noStairs: true })?.nodeIds).toEqual([START_ID, "X"]);
    expect(findRoute(at("exit", true), SIZE, { noStairs: true })?.nodeIds).toEqual([START_ID, "X"]);
  });

  test("takes the exit right there, or either direction once it's blocked", () => {
    expect(findRoute(at("exit"), SIZE)?.nodeIds).toEqual([START_ID, "M"]);
    expect(findRoute(at("exit"), SIZE, { blockedEdges: [[START_ID, "M"]] })?.nodeIds).toEqual([START_ID, "X"]);
  });

  test("a printed route from there works too", () => {
    const printedRoutes: PrintedRoutes = [{ label: "primary", nodeIds: ["W", "M", "X"] }];
    expect(findRoute(at("elevator", null, { printedRoutes }), SIZE)).toMatchObject({
      source: "printed",
      nodeIds: [START_ID, "X"],
    });
  });

  test("a printed route that runs through an exit ends there", () => {
    const printedRoutes: PrintedRoutes = [{ label: "primary", nodeIds: ["W", "M", "X"] }];
    const sign = at("exit", null, { printedRoutes });
    expect(findRoute(testSign({ ...sign, youAreHere: [500, 300] }), SIZE)?.nodeIds).toEqual([START_ID, "M"]);
    expect(findRoute(sign, SIZE)?.nodeIds).toEqual([START_ID, "M"]);
    expect(findRoute(sign, SIZE, { blockedEdges: [[START_ID, "M"]] })?.nodeIds).toEqual([START_ID, "X"]);
  });

  test("START_ID next to itself is not a hallway", () => {
    expect(() => findRoute(at("elevator"), SIZE, { blockedEdges: [[START_ID, "M"]] })).toThrow(/M/);
  });
});

describe("hallways the person must not take by mistake", () => {
  // C (stairs) is up the first hallway on the right. D (no stairs) is up the second.
  const twoRights = floorOf(
    [500, 700],
    [["J2", 500, 900, "deadend"], ["J1", 500, 500, "junction"], ["K", 500, 200, "corner"], ["C", 100, 500, "exit", true], ["D", 100, 200, "exit", false]],
    ["J2-J1", "J1-K", "J1-C", "K-D"],
  );

  test.each([
    ["blocked", { blockedEdges: [["J1", "C"]] as [string, string][] }],
    ["only stairs", { noStairs: true }],
  ])("mentions a passed hallway to an exit that is %s", (_name, options) => {
    expect(findRoute(twoRights, SIZE, options)?.text).toBe(
      "Go left. Pass 1 side hallway on your right. Turn right. You're at the exit.",
    );
  });

  test("mentions an exit door passed on the way", () => {
    const nodes = twoRights.nodes.map((n) => (n.id === "C" ? { ...n, point: [440, 500] as [number, number] } : n));
    expect(findRoute(testSign({ ...twoRights, nodes }), SIZE, { noStairs: true })?.text).toBe(
      "Go left. Pass 1 exit on your right. Turn right. You're at the exit.",
    );
  });

  test.each([
    ["right, when the other way is dead ahead", [500, 100], [200, 190], "right"],
    ["left, when the other way is dead ahead", [500, 100], [800, 190], "left"],
    ["right, when the fork is even", [650, 100], [350, 100], "right"],
  ] as [string, [number, number], [number, number], string][])("at a fork, says to keep %s", (_name, f, a, side) => {
    const sign = floorOf(
      [500, 700],
      [["J2", 500, 900, "deadend"], ["J1", 500, 500, "junction"], ["F", ...f, "deadend"], ["A", ...a, "exit"]],
      ["J2-J1", "J1-F", "J1-A"],
    );
    expect(findRoute(sign, SIZE)?.text).toBe(`Go left. Keep ${side}. You're at the exit.`);
  });
});

test("blocking one of two exit doors side by side leaves the other", () => {
  const sign = floorOf(
    [500, 700],
    [["J2", 500, 900, "deadend"], ["J1", 500, 500, "junction"], ["A", 460, 487, "exit"], ["B", 460, 513, "exit"]],
    ["J2-J1", "J1-A", "J1-B"],
  );
  expect(findRoute(sign, SIZE, { blockedEdges: [["J1", "A"]] })?.destination.id).toBe("B");
  expect(findRoute(sign, SIZE, { blockedEdges: [["J1", "B"]] })?.destination.id).toBe("A");
});

describe("imperfect readings", () => {
  // J0 to J2 is the same hallway as J0 to M to J2, read a second time in one piece.
  const overlap = floorOf(
    [500, 300],
    [["J0", 500, 200, "deadend"], ["M", 500, 500, "junction"], ["J2", 500, 800, "junction"], ["B", 500, 950, "exit"], ["H", 900, 500, "deadend"]],
    ["J0-M", "M-J2", "J2-B", "M-H", "J0-J2"],
  );

  test("a hallway read twice at different lengths doesn't get around a block", () => {
    expect(findRoute(overlap, SIZE, { blockedEdges: [["M", "J2"]] })).toBeNull();
    expect(findRoute(overlap, SIZE, { blockedEdges: [["J0", "J2"]] })).toBeNull();
  });

  test("a hallway read twice at different lengths isn't counted as a side hallway", () => {
    const route = findRoute(overlap, SIZE);
    expect(route?.nodeIds).toEqual([START_ID, "M", "J2", "B"]);
    expect(route?.text).toBe("Go right. Pass 1 side hallway on your right. You're at the exit.");
  });

  test("a printed route can use the long version of a hallway read twice", () => {
    const sign = testSign({ ...overlap, printedRoutes: [{ label: "primary", nodeIds: ["J0", "J2", "B"] }] });
    expect(findRoute(sign, SIZE)).toMatchObject({ source: "printed", nodeIds: [START_ID, "M", "J2", "B"] });
  });

  describe("a hallway read twice with an elevator in the middle", () => {
    // Nobody walks through the elevator, but the long version of the hallway passes in front of it.
    const pastElevator = floorOf(
      [500, 300],
      [["J0", 500, 200, "junction"], ["EL", 500, 500, "elevator"], ["J2", 500, 800, "junction"], ["B", 500, 950, "exit"], ["S", 900, 200, "exit"], ["N", 100, 200, "deadend"]],
      ["J0-EL", "EL-J2", "J0-J2", "J2-B", "J0-S", "J0-N"],
    );

    test("can be walked past, unless either version is blocked", () => {
      expect(findRoute(pastElevator, SIZE, { blockedEdges: [["J0", "S"]] })?.text).toBe("Go right. You're at the exit.");
      for (const block of [["EL", "J2"], ["J0", "EL"], ["J0", "J2"]] as [string, string][]) {
        expect(findRoute(pastElevator, SIZE, { blockedEdges: [["J0", "S"], block] })).toBeNull();
      }
    });

    test("one blocked side blocks both versions of it", () => {
      const noSouth: [string, string] = ["J0", "S"];
      for (const id of ["J2", "EL"]) {
        expect(findRoute(pastElevator, SIZE, { blockedEdges: [noSouth, [START_ID, id]] })).toBeNull();
      }
      expect(findRoute(pastElevator, SIZE, { blockedEdges: [noSouth, [START_ID, "J0"]] })?.destination.id).toBe("B");
    });

    test("counts as one side hallway", () => {
      const sign = testSign({ ...pastElevator, youAreHere: [250, 200] });
      expect(findRoute(sign, SIZE)?.text).toBe("Turn around. Pass 1 side hallway on your left. You're at the exit.");
    });
  });

  test("a printed route that doubles back doesn't send anyone to and fro", () => {
    const sign = testSign({ ...overlap, youAreHere: [500, 220], printedRoutes: [{ label: "primary", nodeIds: ["J0", "J2", "M", "J2", "B"] }] });
    expect(findRoute(sign, SIZE)).toMatchObject({ source: "printed", nodeIds: [START_ID, "M", "J2", "B"] });
  });

  test("a short exit door off a junction read twice keeps its direction", () => {
    // The door is straight ahead of J1. J1b was placed a little below it.
    const sign = floorOf(
      [500, 700],
      [["J2", 500, 900, "deadend"], ["J1b", 524, 400, "junction"], ["J1", 496, 400, "junction"], ["A", 492, 377, "exit"], ["F", 800, 400, "deadend"]],
      ["J2-J1b", "J1b-J1", "J1b-A", "J1-F"],
    );
    expect(findRoute(sign, SIZE)?.text).toBe("Go left. Pass 1 side hallway on your left. You're at the exit.");
  });

  test("a junction read as two close nodes doesn't add turns", () => {
    const sign = floorOf(
      [500, 550],
      [["J2", 500, 700, "deadend"], ["J1b", 490, 401, "junction"], ["J1", 500, 400, "junction"], ["A", 500, 100, "exit"], ["F", 800, 400, "deadend"]],
      ["J2-J1b", "J1b-J1", "J1-A", "J1-F"],
    );
    expect(findRoute(sign, SIZE)?.text).toBe("Go left. Pass 1 side hallway on your left. You're at the exit.");
  });

  test("returns null when the person is nowhere near a hallway", () => {
    const sign = floorOf([850, 500], [["P", 200, 200, "deadend"], ["Q", 200, 800, "exit"]], ["P-Q"]);
    expect(findRoute(sign, SIZE)).toBeNull();
  });

  const bend = (door: Sign["doors"][number]) =>
    floorOf(
      [500, 500],
      [["J1", 500, 400, "deadend"], ["K", 500, 700, "corner"], ["N", 100, 700, "exit"]],
      ["J1-K", "K-N"],
      { doors: [door] },
    );

  test("gives no door number when a door could be on either side of a turn", () => {
    const steps = findRoute(bend({ point: [470, 686], label: null, edge: null }), SIZE)?.steps;
    expect(steps?.map((step) => step.doors)).toEqual([null, null, null]);
  });

  test("trusts the named hallway for a door near a turn", () => {
    const steps = findRoute(bend({ point: [470, 686], label: null, edge: ["J1", "K"] }), SIZE)?.steps;
    expect(steps?.[0].doors).toEqual({ left: 1, right: 0 });
    expect(steps?.[1].doors).toEqual({ left: 0, right: 0 });
  });

  test("gives no door number when a door is far from every hallway", () => {
    const route = findRoute(bend({ point: [800, 600], label: null, edge: null }), SIZE);
    expect(route?.steps[0].doors).toBeNull();
  });

  test("still counts a door next to a junction the person walks straight past", () => {
    const doors = [{ point: [470, 402] as [number, number], label: null, edge: null }];
    const sign = testSign({ ...floor, doors, edges: floor.edges.filter((e) => e.to !== "C" && e.to !== "F") });
    expect(findRoute(sign, SIZE)?.steps[0].doors).toEqual({ left: 0, right: 1 });
  });
});

describe("an exit read right where the person stands, in the middle of another hallway", () => {
  const exit = (point: [number, number]) =>
    extraNode({ id: "X", point, kind: "exit", label: null, needsStairs: null }, "J2");

  test("can be blocked", () => {
    const sign = testSign({ ...exit([500, 550]), youAreHere: [500, 550] });
    expect(findRoute(sign, SIZE, { ignorePrinted: true })?.nodeIds).toEqual([START_ID, "X"]);
    const route = findRoute(sign, SIZE, { ignorePrinted: true, blockedEdges: [[START_ID, "X"]] });
    expect(route?.nodeIds).toEqual([START_ID, "J1", "C"]);
  });

  // X is 20 px to the left, which is as good as here. J1 is to the left too, and is still open.
  test("doesn't block the hallway past it", () => {
    const sign = testSign({ ...exit([500, 540]), youAreHere: [500, 550] });
    const route = findRoute(sign, SIZE, { ignorePrinted: true, blockedEdges: [[START_ID, "X"]] });
    expect(route?.nodeIds).toEqual([START_ID, "J1", "C"]);
  });
});

describe("in a room off the hallway", () => {
  const toC = (youAreHere: [number, number], changes: Partial<Sign> = {}) =>
    findRoute(testSign({ youAreHere, insideRoom: true, ...changes }), SIZE, { noStairs: true })!;

  test("starts by going out, and turns from the way the person walked", () => {
    const route = toC([600, 550]); // 100 px below the hallway.
    expect(route.text).toBe(
      "Go out to the hallway. Turn left. Pass 2 doors on your right. Turn right. You're at the exit, Ramp.",
    );
    expect(route.steps.map((step) => step.turn)).toEqual(["out", "left", "right", "arrive"]);
  });

  test("turns the other way when the room is on the other side", () => {
    expect(toC([400, 550], { doors: [] }).text).toBe(
      "Go out to the hallway. Turn right. Turn right. You're at the exit, Ramp.",
    );
  });

  test("says where the room is, and keeps the rest of the route in the hallway", () => {
    const route = toC([600, 550]);
    expect(route.offHallway).toEqual({ x: 1100, y: 600 });
    expect(route.nodeIds).toEqual([START_ID, "J1", "C"]);
    expect(route.points[0]).toEqual({ x: 1100, y: 500 });
  });

  // Readings saved before Gemini was asked don't say, and a marker that far off is usually in a room.
  test("treats a reading that doesn't say as being in a room", () => {
    expect(toC([600, 550], { insideRoom: null }).text).toBe(toC([600, 550]).text);
  });

  test("doesn't count someone within 2% of the diagonal as being in a room", () => {
    const route = toC([544, 550]); // 44 px. The limit is 44.7 px.
    expect(route.offHallway).toBeNull();
    expect(route.text).toMatch(/^Go left\./);
    expect(toC([546, 550]).text).toMatch(/^Go out to the hallway\./);
  });

  test("goes straight on into a hallway that starts at the door", () => {
    const sign = floorOf([500, 400], [["W", 500, 500, "deadend"], ["X", 500, 900, "exit"]], ["W-X"]);
    expect(findRoute({ ...sign, insideRoom: true }, SIZE)?.text).toBe("Go out to the hallway. Go straight ahead. You're at the exit.");
  });

  // Like the sign with one exit: the stairs are below the end of a hallway to the person's right.
  test("turns toward an exit right outside", () => {
    const sign = floorOf(
      [700, 600],
      [["N", 200, 700, "deadend"], ["J", 700, 700, "junction"], ["X", 760, 700, "exit"]],
      ["N-J", "J-X"],
    );
    expect(findRoute({ ...sign, insideRoom: true }, SIZE)?.text).toBe("Go out to the hallway. Turn right. You're at the exit.");
  });

  // The door of their own room is where they come out, so it may not be one they walk past.
  test("gives no door number when their own door could be counted", () => {
    const route = toC([400, 550]); // Doors 201 and 202 are on this side, and 202 is the closest.
    expect(route.steps[1].doors).toBeNull();
    expect(route.text).not.toMatch(/door/);
  });

  test("still counts when their own door is behind them", () => {
    const own = { point: [470, 560] as [number, number], label: "203", edge: null };
    expect(toC([400, 550], { doors: [...floor.doors, own] }).steps[1].doors).toEqual({ left: 0, right: 2 });
  });
});

describe("in an open area off the hallway", () => {
  const toC = (youAreHere: [number, number], changes: Partial<Sign> = {}) =>
    findRoute(testSign({ youAreHere, insideRoom: false, ...changes }), SIZE, { noStairs: true })!;

  // "Go out" would mean nothing to someone who is already out of every room.
  test("says which way the hallway is, then turns from the way the person walked", () => {
    const sign = floorOf([500, 600], [["W", 500, 500, "corner"], ["X", 900, 500, "exit"]], ["W-X"]);
    const route = findRoute({ ...sign, insideRoom: false }, SIZE)!; // The hallway starts 200 px to the left.
    expect(route.text).toBe("Go left to the hallway. Turn left. You're at the exit.");
    expect(route.steps.map((step) => step.turn)).toEqual(["left", "left", "arrive"]);
    expect(route.offHallway).toEqual({ x: 1200, y: 500 });
  });

  test("says right when the hallway is on the right", () => {
    const sign = floorOf([500, 400], [["W", 500, 500, "corner"], ["X", 900, 500, "exit"]], ["W-X"]);
    expect(findRoute({ ...sign, insideRoom: false }, SIZE)?.text).toBe(
      "Go right to the hallway. Turn right. You're at the exit.",
    );
  });

  test("says straight ahead when the hallway is up the map, and turn around when it is down", () => {
    expect(toC([600, 550], { doors: [] }).text).toMatch(/^Go straight ahead to the hallway\. Turn left\. /);
    expect(toC([400, 550], { doors: [] }).text).toMatch(/^Turn around and go to the hallway\. Turn right\. /);
  });

  // Nobody comes out of a door here, so every door ahead is one they walk past.
  test("counts the doors, because none of them is their own", () => {
    expect(toC([400, 550]).steps[1].doors).toEqual({ left: 0, right: 2 });
  });

  test("says nothing extra within 2% of the diagonal", () => {
    expect(toC([544, 550]).text).toMatch(/^Go left\. Pass/);
  });
});

describe("linking steps to the line", () => {
  test("each step says which points of the line it covers", () => {
    const route = findRoute(floor, SIZE, { noStairs: true })!;
    expect(route.nodeIds).toEqual([START_ID, "J1", "C"]);
    expect(route.steps.map(({ turn, stretch }) => [turn, stretch])).toEqual([
      ["left", [0, 1]],
      ["right", [1, 2]],
      ["arrive", [2, 2]],
    ]);
  });

  test("a step that goes straight through a junction covers both parts", () => {
    const route = findRoute(floor, SIZE)!;
    expect(route.nodeIds).toEqual([START_ID, "J1", "A"]);
    expect(route.steps[0]).toMatchObject({ turn: "left", stretch: [0, 2] });
  });

  test("each step says which doors it counts, and on which side", () => {
    const route = findRoute(floor, SIZE)!;
    expect(route.steps[0].passed).toEqual([{ door: 0, side: "right" }, { door: 1, side: "right" }]);
    expect(route.steps[1].passed).toEqual([]);
  });

  test("lists no doors when they can't be counted", () => {
    const route = findRoute(testSign({ dropped: { doors: 1, printedRoutes: [] } }), SIZE)!;
    expect(route.steps[0]).toMatchObject({ doors: null, passed: [] });
  });
});

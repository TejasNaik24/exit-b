import { describe, expect, test } from "vitest";
import { findBackup } from "./backup";
import { ALL, reading, SAVED } from "./fixtures/readings";
import { findRoute, type Route } from "./route";

const say = (route: Route | null) => {
  if (!route) return "none";
  const turns = route.steps.slice(0, -1).map(({ turn, doors }) => (doors ? `${turn} ${doors.left}/${doors.right}` : turn));
  return [route.destination.id, ...turns].join(", ");
};

/** Exit A, Exit B, and both again without stairs. */
function waysOut({ sign, size }: (typeof ALL)[number]) {
  const ways = [false, true].map((noStairs) => {
    const a = findRoute(sign, size, { noStairs });
    return { a, b: a && findBackup(sign, size, a, { noStairs }) };
  });
  return { a: ways[0].a, b: ways[0].b, noStairsA: ways[1].a, noStairsB: ways[1].b };
}

// The real signs, as they came out before the UI was built. The first is the exit, then each turn with its doors left/right.
const EXPECTED: [name: string, a: string, b: string, noStairsA: string, noStairsB: string][] = [
  ["first/01", "E3, right 1/0, left 0/3", "E2, right 1/0, right 5/2, right 0/0", "none", "none"],
  ["first/02", "E2, left 0/0, right 0/0, left 0/0", "E1, right 0/0, around 0/0", "none", "none"],
  ["first/03", "none", "none", "none", "none"],
  ["first/04", "E_mid, out, right, right 0/0", "E_TR, out, left, right, left 0/0", "none", "none"],
  ["first/05", "EX1, out, left 0/0, left 0/0, right 0/0", "EX2, out, left 0/0, left 0/0, right 0/0", "none", "none"],
  ["first/06", "E4, around 0/2", "E3, straight 0/1, left 0/0", "E4, around 0/2", "E3, straight 0/1, left 0/0"],
  ["first/07", "S1, right 0/0, left 0/0", "E1, right 0/0, left 0/0", "none", "none"],
  ["first/08", "X1, right 0/0, right", "X2, left 0/0, left 0/0, left", "none", "none"],
  ["first/09", "E2, right 0/0, left 0/0, left 0/0", "E1, left 3/1, right 0/0, left 0/0", "none", "none"],
  ["first/10", "E1, around 2/0, right 0/0", "E2, around 4/0", "E1, around 2/0, right 0/0", "E2, around 4/0"],
  ["first/11", "E1, left 0/0, left 2/2, left 0/0, right 0/0, left 0/0", "none", "none", "none"],
  ["first/12", "E3, right 0/0, right 0/0", "E2, left 0/0, left 0/0", "E3, right 0/0, right 0/0", "E2, left 0/0, left 0/0"],
  ["first/13", "none", "none", "none", "none"],
  ["first/14", "E1, out, right 0/0", "none", "none", "none"],
  ["first/15", "E3", "E2, straight 0/0, right 0/0", "E3", "none"],
  ["second/01", "E1, left 6/8", "E2, right, right, right", "none", "none"],
  ["second/02", "E2, left 0/0, right 0/0", "E1, right 0/0, around 0/0", "none", "none"],
  ["second/03", "E2, right 0/0", "E1, straight 0/0, left 0/0, right 0/0", "none", "none"],
  ["second/04", "E2, out, right 0/0, right 0/0", "E3, out, left 0/0, right 0/0, left 0/0", "none", "none"],
  ["second/06", "E4, around 0/0", "E3, straight 0/0, left 0/0", "E4, around 0/0", "E3, straight 0/0, left 0/0"],
  ["second/08", "E1, right 0/0", "E2, around 0/0, left 0/0", "none", "none"],
  ["second/11", "E1, out, left 0/0, left 0/0, right 0/0, left 0/0", "none", "none", "none"],
  ["second/12", "E3, right 0/0, right 0/0", "E2, left 0/0, left 0/0", "E3, right 0/0, right 0/0", "E2, left 0/0, left 0/0"],
  ["second/13", "none", "none", "none", "none"],
];

describe("the saved readings", () => {
  test("are all here", () => {
    expect(EXPECTED.map(([name]) => name)).toEqual(SAVED.map(({ name }) => name.slice(0, name.indexOf("/") + 3)));
  });

  test.each(EXPECTED)("%s keeps its ways out", (name, a, b, noStairsA, noStairsB) => {
    const ways = waysOut(reading(name));
    expect([ways.a, ways.b, ways.noStairsA, ways.noStairsB].map(say)).toEqual([a, b, noStairsA, noStairsB]);
  });
});

// On sign 02, a second hallway leads back to the stairs right behind the first one. In the photo they're only 1% of its diagonal apart.
describe("two hallways side by side", () => {
  test("nobody is sent through the wall between them, wherever they stand", () => {
    const one = reading("second/02");
    for (let x = 561; x < 718; x += 3) {
      // From the elevators to just before the end of the first one.
      const youAreHere: [number, number] = [427 + (8 * (x - 561)) / 177, x];
      const { a, b } = waysOut({ ...one, sign: { ...one.sign, youAreHere, insideRoom: false } });
      expect([a, b].map((route) => route?.destination.id).sort(), `${youAreHere}`).toEqual(["E1", "E2"]);
      const behind = [a, b].find((route) => route?.destination.id === "E1");
      expect(behind?.nodeIds.slice(-3), `${youAreHere}`).toEqual(["J4", "C1", "E1"]);
    }
  });

  test("not even if Gemini points a little lower", () => {
    const one = reading("first/02");
    const nodes = one.sign.nodes.map((node) => (node.id === "C2" ? { ...node, point: [node.point[0] + 3, node.point[1]] as [number, number] } : node));
    const { a, b } = waysOut({ ...one, sign: { ...one.sign, nodes } });
    expect([a, b].map((route) => route?.destination.id)).toEqual(["E2", "E1"]);
    for (const { nodeIds } of [a!, b!]) {
      nodeIds.slice(2).forEach((to, i) => {
        const from = nodeIds[i + 1];
        expect(one.sign.edges.some((edge) => [edge.from, edge.to].sort().join() === [from, to].sort().join()), `${from} to ${to}`).toBe(true);
      });
    }
  });
});

describe("the made-up readings", () => {
  test("without stairs, only the refuge area is left, and nothing behind it", () => {
    const { a, b, noStairsA, noStairsB } = waysOut(reading("made-up/refuge"));
    expect([a, b, noStairsA, noStairsB].map((route) => route?.destination.id)).toEqual(["E1", "E2", "R1", undefined]);
    expect(noStairsA?.text).toContain("Wait there for help.");
  });

  test("a dot but no way out", () => {
    expect(waysOut(reading("made-up/noWayOut")).a).toBeNull();
  });

  test("a printed route that leads past a nearer exit", () => {
    const { a, b } = waysOut(reading("made-up/pastNearerExit"));
    expect(a).toMatchObject({ source: "printed", destination: { id: "E2" } });
    expect(b?.destination.id).toBe("E1");
  });

  test("no map corners", () => {
    const { sign, size } = reading("made-up/noCorners");
    expect(sign.mapCorners).toBeNull();
    expect(findRoute(sign, size)).not.toBeNull();
  });

  test("someone in an open area first gets to the hallway", () => {
    const { a } = waysOut(reading("made-up/openArea"));
    expect(a?.offHallway).not.toBeNull();
    expect(a?.steps[0].text).toBe("Go straight ahead to the hallway.");
  });
});

describe("which part of the line each step covers", () => {
  const routes = ALL.flatMap((each) =>
    Object.entries(waysOut(each)).flatMap(([which, route]) => (route ? [{ name: `${each.name} ${which}`, route }] : [])),
  );

  test.each(routes)("$name: no gaps from the start to the exit", ({ route }) => {
    const last = route.points.length - 1;
    const walked = route.steps.slice(route.offHallway ? 1 : 0);
    if (route.offHallway) expect(route.steps[0].stretch).toBeNull();

    expect(walked[walked.length - 1]).toMatchObject({ turn: "arrive", stretch: [last, last] });
    if (walked.length === 1) return; // Already there.
    expect(walked[0].stretch![0]).toBe(0);
    expect(walked[walked.length - 2].stretch![1]).toBe(last);
    for (let i = 1; i < walked.length - 1; i++) expect(walked[i].stretch![0]).toBe(walked[i - 1].stretch![1]);
    for (const { stretch } of walked.slice(0, -1)) expect(stretch![1]).toBeGreaterThan(stretch![0]);
  });

  test.each(routes)("$name: the doors it lists are the doors it counts", ({ route }) => {
    for (const { doors, passed } of route.steps) {
      const on = (side: string) => passed.filter((door) => door.side === side).length;
      expect({ left: on("left"), right: on("right") }).toEqual(doors ?? { left: 0, right: 0 });
      expect(new Set(passed.map(({ door }) => door)).size).toBe(passed.length);
    }
  });

  test("first-score 15 is already at the exit, so arriving is the only step", () => {
    expect(waysOut(reading("first/15")).a?.steps.map(({ turn }) => turn)).toEqual(["arrive"]);
  });
});

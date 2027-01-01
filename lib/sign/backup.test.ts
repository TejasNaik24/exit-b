import { describe, expect, test } from "vitest";
import { findBackup } from "./backup";
import { findRoute, START_ID, type Route } from "./route";
import type { Sign } from "./schema";
import { SIZE, testSign } from "./testFloor";

const green = (sign: Sign): Route => findRoute(sign, SIZE, { ignorePrinted: true })!;
const backup = (sign: Sign) => findBackup(sign, SIZE, green(sign));

describe("findBackup", () => {
  test("goes to a different exit", () => {
    const sign = testSign();
    expect(green(sign).destination.id).toBe("C");
    expect(backup(sign)).toMatchObject({ source: "computed", destination: { id: "B" }, nodeIds: [START_ID, "J2", "B"] });
  });

  // C can be reached straight from J1, and also round the corner K. Both are shorter than going to B.
  test("closes every hallway into an exit that has two", () => {
    const floor = testSign();
    const sign = testSign({
      nodes: [...floor.nodes, { id: "K", point: [300, 450], kind: "corner", label: null, needsStairs: null }],
      edges: [...floor.edges, { from: "J1", to: "K" }, { from: "K", to: "C" }],
    });
    expect(green(sign).nodeIds).toEqual([START_ID, "J1", "C"]);
    const onlyOneBlocked = findRoute(sign, SIZE, { ignorePrinted: true, blockedEdges: [["J1", "C"]] });
    expect(onlyOneBlocked?.nodeIds).toEqual([START_ID, "J1", "K", "C"]);
    expect(backup(sign)?.nodeIds).toEqual([START_ID, "J2", "B"]);
  });

  test("lets someone part of the way along the exit's own hallway turn back", () => {
    const sign = testSign({ youAreHere: [500, 250] }); // Between A and J1, closer to A.
    expect(green(sign).nodeIds).toEqual([START_ID, "A"]);
    expect(findRoute(sign, SIZE, { ignorePrinted: true, blockedEdges: [["J1", "A"]] })).toBeNull();
    expect(backup(sign)?.nodeIds).toEqual([START_ID, "J1", "C"]);
  });

  test("lets someone standing at the exit leave it", () => {
    const sign = testSign({ youAreHere: [500, 100] });
    expect(green(sign).nodeIds).toEqual([START_ID, "A"]);
    expect(backup(sign)?.nodeIds).toEqual([START_ID, "J1", "C"]);
  });

  test("is null when there is no other exit", () => {
    const floor = testSign();
    const sign = testSign({
      nodes: floor.nodes.map((node) => (node.id === "A" || node.id === "B" ? { ...node, kind: "deadend" } : node)),
      printedRoutes: [],
    });
    expect(green(sign).destination.id).toBe("C");
    expect(backup(sign)).toBeNull();
  });

  // A and B need stairs. Only C and D don't.
  test("stays off stairs when asked", () => {
    const floor = testSign();
    const noStairs = findRoute(floor, SIZE, { noStairs: true })!;
    expect(noStairs.destination.id).toBe("C");
    expect(findBackup(floor, SIZE, noStairs)?.destination.id).toBe("B");
    expect(findBackup(floor, SIZE, noStairs, { noStairs: true })).toBeNull();

    const withRamp = testSign({
      nodes: [...floor.nodes, { id: "D", point: [100, 700], kind: "exit", label: "Ramp 2", needsStairs: false }],
      edges: [...floor.edges, { from: "J2", to: "D" }],
    });
    const first = findRoute(withRamp, SIZE, { noStairs: true })!;
    const second = findBackup(withRamp, SIZE, first, { noStairs: true })!;
    expect(new Set([first.destination.id, second.destination.id])).toEqual(new Set(["C", "D"]));
  });
});

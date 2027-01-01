import type { Sign, SignReading } from "./schema";

// A small hand-made floor. In a 2000 x 1000 photo, with the person between J1 and J2:
//
//              C (ramp)
//              |   door door
//   A (stairs)-J1-------*-------J2-------B (stairs)
//              |
//              F (dead end)
export const SIZE = { width: 2000, height: 1000 };

export function testReading(changes: Partial<SignReading> = {}): SignReading {
  return {
    isEvacuationMap: true,
    floorLabel: "Level 2",
    mapCorners: {
      topLeft: [50, 50],
      topRight: [50, 980],
      bottomRight: [900, 980],
      bottomLeft: [900, 50],
    },
    youAreHere: [520, 550],
    insideRoom: false,
    nodes: [
      { id: "J1", point: [500, 400], kind: "junction", label: null, needsStairs: null },
      { id: "J2", point: [500, 700], kind: "junction", label: null, needsStairs: null },
      { id: "A", point: [500, 100], kind: "exit", label: "Stair A", needsStairs: true },
      { id: "B", point: [500, 950], kind: "exit", label: "Stair B", needsStairs: true },
      { id: "C", point: [100, 400], kind: "exit", label: "Ramp", needsStairs: false },
      { id: "F", point: [800, 400], kind: "deadend", label: null, needsStairs: null },
    ],
    edges: [
      { from: "J1", to: "J2" },
      { from: "J1", to: "A" },
      { from: "J2", to: "B" },
      { from: "J1", to: "C" },
      { from: "J1", to: "F" },
    ],
    doors: [
      { point: [470, 450], label: "201", edge: ["J1", "J2"] },
      { point: [470, 500], label: "202", edge: ["J1", "J2"] },
    ],
    printedRoutes: [
      { label: "primary", nodeIds: ["J1", "A"] },
      { label: "secondary", nodeIds: ["J2", "B"] },
    ],
    unsure: [],
    ...changes,
  };
}

export function testSign(changes: Partial<Sign> = {}): Sign {
  return { ...testReading(), warnings: [], dropped: { doors: 0, printedRoutes: [] }, ...changes };
}

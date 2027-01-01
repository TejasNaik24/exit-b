import type { SignReading } from "../schema";

// Hand-made floors for cases that none of the saved readings has.

type MadeUp = { size: { width: number; height: number }; reading: SignReading };

const SIZE = { width: 1600, height: 1000 };

const node = (
  id: string,
  point: [number, number],
  kind: SignReading["nodes"][number]["kind"] = "junction",
  label: string | null = null,
  needsStairs: boolean | null = null,
) => ({ id, point, kind, label, needsStairs });

const door = (point: [number, number], edge: [string, string], label: string | null = null) => ({ point, edge, label });

const sign = (reading: Partial<SignReading>): MadeUp => ({
  size: SIZE,
  reading: {
    isEvacuationMap: true,
    floorLabel: null,
    mapCorners: { topLeft: [100, 60], topRight: [100, 940], bottomRight: [880, 940], bottomLeft: [880, 60] },
    youAreHere: null,
    insideRoom: false,
    nodes: [],
    edges: [],
    doors: [],
    printedRoutes: [],
    unsure: [],
    ...reading,
  },
});

export const MADE_UP = {
  /** Both exits need stairs, so without stairs only the refuge area is left. */
  refuge: sign({
    floorLabel: "Level 3",
    youAreHere: [480, 430],
    nodes: [
      node("E1", [480, 90], "exit", "Stair 1", true),
      node("J1", [480, 300]),
      node("J2", [480, 640]),
      node("E2", [480, 910], "exit", "Stair 2", true),
      node("R1", [800, 300], "refuge", "Refuge"),
      node("L1", [180, 640], "elevator"),
    ],
    edges: [
      { from: "E1", to: "J1" },
      { from: "J1", to: "J2" },
      { from: "J2", to: "E2" },
      { from: "J1", to: "R1" },
      { from: "J2", to: "L1" },
    ],
    doors: [
      door([450, 180], ["E1", "J1"], "301"),
      door([510, 180], ["E1", "J1"], "302"),
      door([450, 380], ["J1", "J2"], "303"),
      door([510, 380], ["J1", "J2"], "304"),
      door([450, 560], ["J1", "J2"], "305"),
      door([510, 560], ["J1", "J2"], "306"),
      door([450, 780], ["J2", "E2"], "307"),
      door([510, 780], ["J2", "E2"], "308"),
    ],
  }),

  /** A ring of hallways with a dot, but the sign marks no way out. */
  noWayOut: sign({
    youAreHere: [240, 500],
    nodes: [
      node("C1", [240, 200], "corner"),
      node("C2", [240, 800], "corner"),
      node("C3", [740, 800], "corner"),
      node("C4", [740, 200], "corner"),
      node("S1", [740, 500], "stairs"),
    ],
    edges: [
      { from: "C1", to: "C2" },
      { from: "C2", to: "C3" },
      { from: "C3", to: "S1" },
      { from: "S1", to: "C4" },
      { from: "C4", to: "C1" },
    ],
    doors: [door([210, 350], ["C1", "C2"]), door([210, 650], ["C1", "C2"]), door([490, 830], ["C2", "C3"])],
  }),

  /** The sign's own route leads to E2. E1 is closer. */
  pastNearerExit: sign({
    youAreHere: [500, 187.5],
    nodes: [
      node("D1", [500, 90], "deadend"),
      node("J1", [500, 312.5]),
      node("E1", [330, 312.5], "exit", "North", false),
      node("J2", [500, 437.5]),
      node("E2", [640, 437.5], "exit", "South", false),
      node("D2", [500, 880], "deadend"),
    ],
    edges: [
      { from: "D1", to: "J1" },
      { from: "J1", to: "E1" },
      { from: "J1", to: "J2" },
      { from: "J2", to: "E2" },
      { from: "J2", to: "D2" },
    ],
    doors: [door([470, 250], ["D1", "J1"]), door([530, 250], ["D1", "J1"]), door([470, 375], ["J1", "J2"])],
    printedRoutes: [{ label: "primary", nodeIds: ["J1", "J2", "E2"] }],
  }),

  noCorners: sign({
    mapCorners: null,
    youAreHere: [500, 620],
    nodes: [
      node("E1", [500, 80], "exit", "West", true),
      node("J1", [500, 500]),
      node("E2", [500, 920], "exit", "East", false),
      node("E3", [850, 500], "exit", "Garden", false),
    ],
    edges: [
      { from: "E1", to: "J1" },
      { from: "J1", to: "E2" },
      { from: "J1", to: "E3" },
    ],
    doors: [
      door([470, 200], ["E1", "J1"]),
      door([530, 200], ["E1", "J1"]),
      door([470, 380], ["E1", "J1"]),
      door([470, 720], ["J1", "E2"]),
      door([530, 720], ["J1", "E2"]),
      door([700, 480], ["J1", "E3"]),
    ],
  }),

  /** Someone in a lobby, away from the hallway but not in a room. */
  openArea: sign({
    youAreHere: [560, 520],
    nodes: [
      node("E1", [400, 80], "exit", "Stair A", true),
      node("J1", [400, 300]),
      node("J2", [400, 700]),
      node("E2", [400, 930], "exit", "Ramp", false),
      node("D1", [780, 300], "deadend"),
    ],
    edges: [
      { from: "E1", to: "J1" },
      { from: "J1", to: "J2" },
      { from: "J2", to: "E2" },
      { from: "J1", to: "D1" },
    ],
    doors: [door([370, 200], ["E1", "J1"]), door([370, 400], ["J1", "J2"]), door([370, 600], ["J1", "J2"])],
  }),
} satisfies Record<string, MadeUp>;

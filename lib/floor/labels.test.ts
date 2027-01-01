import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { fitLook, GREY } from "../scene/look";
import { findBackup } from "../sign/backup";
import { ALL } from "../sign/fixtures/readings";
import { findRoute, type Route } from "../sign/route";
import { buildFloor } from "./build";
import { closeUp, edgesOf, fitCamera, project } from "./camera";
import { BARRIER, barrierHeight, placeBlockage } from "./blockage";
import { atDoor, barrierBox, placeLabels, type Label, type Placed } from "./labels";
import { drawLine } from "./line";
import { isMust, signsOn } from "./signs";
import { INPUTS } from "./testing";
import type { Floor, Rect, Size, View, XY, XYZ } from "./types";

const FREE: Rect = { x: 0, y: 0, width: 600, height: 400 };
const nothing = { free: FREE, keepClear: [], lines: [], before: [] };
const label = (id: string, x: number, y: number, more: Partial<Label> = {}): Label => {
  return { id, at: { x, y }, size: { width: 100, height: 30 }, must: true, ...more };
};
const boxOf = (placed: Placed, labels: Label[]): Rect => {
  const { size } = labels.find(({ id }) => id === placed.id)!;
  return { x: placed.x, y: placed.y, ...size };
};
const overlap = (p: Rect, q: Rect) => p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;

describe("placeLabels", () => {
  test("puts a label right above its place", () => {
    const [placed] = placeLabels([label("a", 300, 200)], nothing);
    expect(placed.x).toBe(250);
    expect(placed.y).toBeLessThan(170);
    expect(placed.y).toBeGreaterThan(155);
  });

  test("the more important one gets the better spot", () => {
    const labels = [label("a", 300, 200), label("b", 310, 200)];
    const [a, b] = placeLabels(labels, nothing);
    expect(a.x).toBe(250);
    expect(overlap(boxOf(a, labels), boxOf(b, labels))).toBe(false);
  });

  test("one that is fixed stands exactly on its place, and the others make room, even more important ones", () => {
    const labels = [label("you", 320, 190), label("door", 300, 200, { isFixed: true, size: { width: 60, height: 110 } })];
    const [you, door] = placeLabels(labels, nothing);
    expect(door).toMatchObject({ id: "door", x: 270, y: 90 });
    expect(you.spot).not.toBeNull();
    expect(overlap(boxOf(you, labels), boxOf(door, labels))).toBe(false);
  });

  test("a fixed one stays where it is at the edge, in a crowd and on the dot, but not outside", () => {
    const door = (x: number, y: number) => label("door", x, y, { isFixed: true, size: { width: 60, height: 110 } });
    expect(placeLabels([door(5, 40)], nothing)[0]).toMatchObject({ x: -25, y: -70 });
    expect(placeLabels([door(300, 200)], { ...nothing, keepClear: [{ x: 290, y: 150, width: 20, height: 20 }] })[0]).toMatchObject({ x: 270, y: 90 });
    expect(placeLabels([door(900, 200)], nothing)[0].spot).toBeNull();
  });

  test("keeps off the dot", () => {
    const dot = { x: 286, y: 150, width: 28, height: 28 };
    const labels = [label("a", 300, 200)];
    expect(overlap(boxOf(placeLabels(labels, { ...nothing, keepClear: [dot] })[0], labels), dot)).toBe(false);
  });

  test("stays inside, even in a corner", () => {
    for (const [x, y] of [[0, 0], [600, 0], [0, 400], [600, 400]]) {
      const [{ spot, ...placed }] = placeLabels([label("a", x, y)], nothing);
      expect(spot).not.toBeNull();
      expect(placed.x >= 0 && placed.x + 100 <= 600 && placed.y >= 0 && placed.y + 30 <= 400).toBe(true);
    }
  });

  test("would rather not cover the line", () => {
    const labels = [label("a", 300, 200)];
    const [placed] = placeLabels(labels, { ...nothing, lines: [{ points: [{ x: 200, y: 175 }, { x: 390, y: 175 }], half: 0 }] });
    expect(placed.spot).not.toBeNull();
    expect(placed.y > 175 || placed.y + 30 < 175).toBe(true);
  });

  test("a line is as wide as it's drawn, so a sign doesn't cut off its edge either", () => {
    const labels = [label("a", 300, 200)];
    const beside = (half: number) => placeLabels(labels, { ...nothing, lines: [{ points: [{ x: 355, y: 0 }, { x: 355, y: 400 }], half }] })[0].x + 100;
    expect(beside(0)).toBe(350);
    expect(beside(8)).toBeLessThanOrEqual(347);
  });

  test("leaves out what isn't important and doesn't fit", () => {
    const rooms = Array.from({ length: 30 }, (_, i) => label(`r${i}`, 300 + i, 200, { must: false }));
    const placed = placeLabels([label("a", 300, 200), ...rooms], nothing);
    expect(placed[0].spot).not.toBeNull();
    expect(placed.filter(({ spot }) => spot === null).length).toBeGreaterThan(5);
  });

  test("a room's number only stands on the side of its room, even if it stood elsewhere before", () => {
    for (let turn = 0; turn < 24; turn++) {
      const toward = { x: Math.cos((turn * Math.PI) / 12) * 30, y: Math.sin((turn * Math.PI) / 12) * 30 };
      const labels = [label("a", 300, 200, { toward, size: { width: 30, height: 18 }, must: false })];
      for (const before of [[], [{ id: "a", x: 0, y: 0, spot: 0 }], [{ id: "a", x: 0, y: 0, spot: 7 }]]) {
        const [placed] = placeLabels(labels, { ...nothing, before });
        expect(placed.spot).not.toBeNull();
        const middle = { x: placed.x + 15 - 300, y: placed.y + 9 - 200 };
        expect(middle.x * toward.x + middle.y * toward.y).toBeGreaterThan(0);
      }
    }
  });

  test("leaves out what is off the screen or behind the camera", () => {
    expect(placeLabels([label("a", 900, 200)], nothing)[0].spot).toBeNull();
    expect(placeLabels([label("a", 0, 0, { at: null })], nothing)[0].spot).toBeNull();
  });

  test("keeps its spot while the floor moves, as long as there's room", () => {
    // First something is in the way, so it goes beside. Then that's gone, but it stays.
    const wall = { x: 200, y: 100, width: 200, height: 95 };
    const labels = [label("a", 300, 200)];
    const before = placeLabels(labels, { ...nothing, keepClear: [wall] });
    const moved = placeLabels([label("a", 304, 203)], { ...nothing, before });
    expect(moved[0].spot).toBe(before[0].spot);
    expect(moved[0].x - before[0].x).toBe(4);
    expect(placeLabels([label("a", 304, 203)], nothing)[0].spot).not.toBe(before[0].spot);
  });
});

test.each([4, 7])("the box around a barrier %i wide holds all of it and its stripes on the floor, and not more", (wide) => {
  const screen = { width: 1440, height: 900 };
  const camera = fitCamera([[0, 0, 0], [100, 0, 60]], { turn: 0.4, tilt: 0.7, zoom: 1, focus: { x: 50, y: 30 } }, screen, { x: 0, y: 0, ...screen });
  const box = barrierBox({ at: { x: 40, y: 20 }, angle: 0, along: 10, onExit: false, wide }, 2, 1.5, camera, screen)!;
  // You walk to the right, so the stripes lie from y = 18 to 22. The barrier can be wider than the hallway.
  const [near, far, high] = [40 - BARRIER.zone / 2, 40 + BARRIER.zone / 2, barrierHeight({ wide }, 1.5)];
  const [left, right] = [20 - wide / 2, 20 + wide / 2];
  const corners = [[near, 0, 18], [near, 0, 22], [far, 0, 18], [far, 0, 22], [40, 0, left], [40, 0, right], [40, high, left], [40, high, right]].map((p) => project(camera, p as XYZ, screen)!);
  for (const { x, y } of corners) {
    expect(x >= box.x - 0.01 && x <= box.x + box.width + 0.01 && y >= box.y - 0.01 && y <= box.y + box.height + 0.01).toBe(true);
  }
  expect(box.width).toBeCloseTo(Math.max(...corners.map(({ x }) => x)) - Math.min(...corners.map(({ x }) => x)));
  expect(box.height).toBeCloseTo(Math.max(...corners.map(({ y }) => y)) - Math.min(...corners.map(({ y }) => y)));
});

/** Every screen with the space that no panel covers. */
const SCREENS: { screen: Size; free: Rect; exit: Size; you: Size; room: Size }[] = [
  ...([[1920, 1080], [1440, 900], [1280, 720], [1024, 768]] as const).map(([width, height]) => ({
    screen: { width, height },
    free: { x: 400, y: 64, width: width - 400, height: height - 64 },
    exit: { width: 124, height: 40 }, you: { width: 64, height: 26 }, room: { width: 40, height: 18 },
  })),
  ...([[430, 932], [390, 844], [375, 667]] as const).map(([width, height]) => ({
    screen: { width, height },
    free: { x: 0, y: 52, width, height: Math.round(height * 0.55) - 52 },
    exit: { width: 96, height: 32 }, you: { width: 52, height: 22 }, room: { width: 34, height: 16 },
  })),
];
const TURNS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

test.each(ALL)("$name: labels never touch, and you, A and B are always there", ({ sign, size }) => {
  const floor = buildFloor(sign, size, null);
  const a = findRoute(sign, size);
  const noStairs = findRoute(sign, size, { noStairs: true });
  const states: { a: Route | null; b: Route | null }[] = [
    { a, b: null },
    { a, b: a && findBackup(sign, size, a) },
    { a: noStairs, b: null },
    { a, b: a && findBackup(sign, size, a, { noStairs: true }) },
  ];
  for (const state of states) for (const at of SCREENS) for (const turn of TURNS) check(floor, state, at, turn);

  function check(floor: Floor, { a, b }: { a: Route | null; b: Route | null }, { screen, free, exit, you, room }: (typeof SCREENS)[number], turn: number) {
    const lines = [a, b].map((route) => (route && drawLine(route, floor)?.points) || []);
    const view: View = { turn, tilt: 0.8, zoom: 1, focus: { x: 0, y: 0 } };
    const inside = { x: free.x + 16, y: free.y + 40, width: free.width - 32, height: free.height - 56 };
    const all = edgesOf(floor, 3);
    // On a phone, it starts close to the two ways out.
    const isPhone = screen.width < 500;
    const near = lines.flat().flatMap(({ x, y }): XYZ[] => [[x - 8, 0, y], [x + 8, 0, y], [x, 0, y - 8], [x, 0, y + 8]]);
    const camera = fitCamera(all, isPhone && near.length > 0 ? closeUp(near, all, view, screen, inside) : view, screen, inside);
    const on = (p: XY) => project(camera, [p.x, 0, p.y], screen);

    const isMust = (id: string) => id === a?.destination.id || id === b?.destination.id;
    const exits = [...floor.exits].sort((p, q) => Number(isMust(q.id)) - Number(isMust(p.id)));
    const dot = floor.start && on(floor.start);
    const labels: Label[] = [
      ...exits.filter(({ id }) => isMust(id)).map(({ id, at }) => ({ id, at: on(at), size: exit, must: true })),
      ...(dot ? [{ id: "you", at: dot, size: you, must: true }] : []),
      ...exits.filter(({ id }) => !isMust(id)).map(({ id, at }) => ({ id, at: on(at), size: exit, must: false })),
      ...floor.doors.map((door, i) => ({ id: `door ${i}`, ...atDoor(door, 0, camera, screen), size: room, must: false })),
    ];
    const barrier = a && barrierBox(placeBlockage(a, b, floor), floor.halfWidth, 1.5, camera, screen);
    const keepClear = [...(dot ? [{ x: dot.x - 14, y: dot.y - 14, width: 28, height: 28 }] : []), ...(barrier ? [barrier] : [])];
    const placed = placeLabels(labels, { free, keepClear, lines: lines.map((line) => ({ points: line.map((p) => on(p)!), half: 5 })), before: [] });

    const boxes = placed.filter(({ spot }) => spot !== null).map((one) => boxOf(one, labels));
    for (const box of boxes) {
      if (box.x < free.x || box.y < free.y || box.x + box.width > free.x + free.width || box.y + box.height > free.y + free.height) {
        expect.unreachable("a label leaves the free space");
      }
    }
    placed.forEach(({ x, y, spot }, i) => {
      const { at, toward, size } = labels[i];
      if (spot === null || !at || !toward) return;
      const beside = (x + size.width / 2 - at.x) * toward.x + (y + size.height / 2 - at.y) * toward.y;
      if (beside <= 0) expect.unreachable("a room's number is on the wrong side of the hallway");
    });
    boxes.forEach((p, i) => {
      for (const q of [...keepClear, ...boxes.slice(i + 1)]) if (overlap(p, q)) expect.unreachable("a label covers another one, the dot or the barrier");
    });
    const missing = placed.filter(({ spot }, i) => labels[i].must && spot === null).map(({ id }) => id);
    expect(missing, `${screen.width}x${screen.height}, turned ${turn.toFixed(2)}`).toEqual([]);
  }
});

// The barrier grows with the window, and its sign has to get over it.
const WINDOWS = [[1280, 720], [1440, 900], [1728, 1117], [1920, 1080], [2560, 1440]] as const;
const BLOCKED = INPUTS.map((input) => ({ name: input.name, plan: planOf(input) })).filter(({ plan }) => plan.ways.blocked.blockage?.onExit === false);

test.each(BLOCKED)("$name: the sign at the barrier has a place in every window, however the floor is turned", ({ plan }) => {
  const { floor, ways } = plan;
  const { wallHeight } = fitLook(GREY, floor.halfWidth);
  const signs = signsOn(plan, ways, true, true).filter(({ kind }) => kind !== "room");
  for (const [width, height] of WINDOWS) for (const turn of TURNS) {
    const [screen, free] = [{ width, height }, { x: 420, y: 72, width: width - 440, height: height - 100 }];
    const camera = fitCamera(edgesOf(floor, wallHeight), { turn, tilt: 0.58, zoom: 1, focus: floor.start! }, screen, free);
    const size = { you: { width: 54, height: 30 }, blocked: { width: 92, height: 34 }, exit: { width: 110, height: 36 }, place: { width: 110, height: 30 }, room: { width: 40, height: 18 } };
    const placed = placeLabels(signs.map((sign) => ({
      id: sign.id, size: size[sign.kind], must: isMust(sign), at: project(camera, [sign.at.x, sign.kind === "you" ? 0 : wallHeight, sign.at.y], screen),
    })), { free, lines: [], before: [], keepClear: [barrierBox(ways.blocked.blockage!, floor.halfWidth, wallHeight, camera, screen)!] });
    expect(placed.find(({ id }) => id === "blocked")!.spot, `${width}x${height}, turned ${turn.toFixed(2)}`).not.toBeNull();
  }
});

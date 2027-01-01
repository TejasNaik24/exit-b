import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { project } from "../floor/camera";
import { distance } from "../floor/geometry";
import { BARRIER } from "../floor/blockage";
import { alongLine } from "../floor/line";
import { numbersOn } from "../floor/rooms";
import { stepsOf } from "../floor/stairs";
import { INPUTS } from "../floor/testing";
import type { Camera, Rect, Size, XY } from "../floor/types";
import { BUILD_MS, buildAt, foldAt, SHOT_MS } from "../motion/build";
import { atRest } from "../motion/flip";
import type { Moment } from "../motion/moment";
import { planOf } from "../motion/ways";
import { createFlat } from "./flat";
import { GREY, type Look, THIN } from "./look";
import type { Play, Shot } from "./stage";

// The plan drawn by a pen that only remembers what it was asked to draw, and where.

type Matrix = [number, number, number, number, number, number];
type Stroke = { what: string; color: string | { stops: string[] }; alpha: number; points: XY[]; width?: number };

const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix =>
  [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
const through = ([a, b, c, d, e, f]: Matrix, x: number, y: number): XY => ({ x: a * x + c * y + e, y: b * x + d * y + f });

function pretendPen() {
  const drawn: Stroke[] = [];
  const pictures: { picture: unknown; alpha: number; corners: XY[] }[] = [];
  let now = { matrix: [1, 0, 0, 1, 0, 0] as Matrix, fillStyle: "" as Stroke["color"], strokeStyle: "" as Stroke["color"], font: "", textAlign: "start", textBaseline: "alphabetic", globalAlpha: 1, lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalCompositeOperation: "source-over", imageSmoothingQuality: "low", imageSmoothingEnabled: true };
  const saved: typeof now[] = [];
  let path: XY[] = [];
  const add = (x: number, y: number) => void path.push(through(now.matrix, x, y));
  const own = {
    save: () => void saved.push({ ...now }),
    restore: () => void (now = saved.pop() ?? now),
    setTransform: (...to: Matrix) => void (now.matrix = to),
    resetTransform: () => void (now.matrix = [1, 0, 0, 1, 0, 0]),
    transform: (...by: Matrix) => void (now.matrix = times(now.matrix, by)),
    scale: (x: number, y: number) => void (now.matrix = times(now.matrix, [x, 0, 0, y, 0, 0])),
    fillText: (text: string, x: number, y: number) => void drawn.push({ what: `text ${text} in ${now.font}`, color: now.fillStyle, alpha: now.globalAlpha, points: [through(now.matrix, x, y)] }),
    measureText: () => ({ width: 50, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 }),
    translate: (x: number, y: number) => void (now.matrix = times(now.matrix, [1, 0, 0, 1, x, y])),
    rotate: (by: number) => void (now.matrix = times(now.matrix, [Math.cos(by), Math.sin(by), -Math.sin(by), Math.cos(by), 0, 0])),
    beginPath: () => void (path = []),
    moveTo: add, lineTo: add, closePath() {},
    arc: (x: number, y: number) => add(x, y),
    rect(x: number, y: number, w: number, h: number) { add(x, y); add(x + w, y + h); },
    fill: () => void drawn.push({ what: "fill", color: now.fillStyle, alpha: now.globalAlpha, points: path }),
    stroke: () => void drawn.push({ what: "stroke", color: now.strokeStyle, alpha: now.globalAlpha, points: path, width: now.lineWidth }),
    fillRect(x: number, y: number, w: number, h: number) { drawn.push({ what: now.globalCompositeOperation, color: now.fillStyle, alpha: now.globalAlpha, points: [through(now.matrix, x, y), through(now.matrix, x + w, y + h)] }); },
    clearRect() { drawn.length = pictures.length = 0; },
    drawImage(picture: unknown, x: number, y: number, w: number, h: number) { pictures.push({ picture, alpha: now.globalAlpha, corners: [through(now.matrix, x, y), through(now.matrix, x + w, y + h)] }); },
    canvas: { width: 2000, height: 1200 },
    clip() {}, setLineDash() {}, putImageData() {},
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }),
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    createLinearGradient: () => {
      const stops: string[] = [];
      return { stops, addColorStop: (_at: number, color: string) => void stops.push(color) };
    },
  };
  const pen = new Proxy(own, {
    get: (_, name) => own[name as keyof typeof own] ?? now[name as keyof typeof now],
    set: (_, name, value) => Object.assign(now, { [name]: value }) !== null,
  });
  return { pen, drawn, pictures };
}

const screen: Size = { width: 1000, height: 600 };
const free: Rect = { x: 300, y: 50, width: 650, height: 500 };
const photo: Rect = { x: 320, y: 90, width: 600, height: 337.5 };
const view = { turn: 0.4, tilt: 0.9, zoom: 1, focus: { x: 50, y: 30 } };
const HOTEL = INPUTS.find(({ name }) => name.startsWith("second/01"))!;
const plan = planOf(HOTEL);
const normal = { wave: plan.wave, ...plan.ways.normal };
const picture = { width: HOTEL.size.width, height: HOTEL.size.height } as unknown as ImageBitmap;
const play: Play = { floor: plan.floor, photo: picture, size: HOTEL.size, light: null, wave: plan.wave, look: GREY };
const shotOf = (moment: Moment, more: Partial<Shot> = {}): Shot => ({ moment, view, home: view, free, photo, ...more });

let pens: ReturnType<typeof pretendPen>[];
beforeEach(() => {
  pens = [];
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement: () => {
      const made = pretendPen();
      pens.push(made);
      return { style: {}, width: 1, height: 1, getContext: () => made.pen, remove() {} };
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

async function open(more: Partial<Play> = {}) {
  const stage = createFlat({ append() {} } as unknown as HTMLElement);
  stage.resize(screen, { width: 2000, height: 1200 });
  const empty = stage.show(shotOf(buildAt(0, normal)));
  await stage.load({ ...play, ...more });
  return { stage, empty, ...pens[0] };
}
const near = (p: XY, q: XY, within = 0.6) => Math.hypot(p.x - q.x, p.y - q.y) < within;
/** Where a place of the floor is in real pixels. */
const pixelOf = (camera: Camera, { x, y }: XY): XY => {
  const at = project(camera, [x, 0, y], screen)!;
  return { x: at.x * 2, y: at.y * 2 };
};
const colored = (drawn: Stroke[], color: string) => drawn.filter((stroke) => stroke.color === color && stroke.alpha > 0);

test("shows nothing before there's something to show, and after it's cleared", async () => {
  const { stage, empty } = await open();
  expect(empty).toBeNull();
  expect(stage.show(shotOf(buildAt(0, normal)))).not.toBeNull();
  stage.clear();
  expect(stage.show(shotOf(buildAt(0, normal)))).toBeNull();
});

test("starts exactly where the normal picture is", async () => {
  const { stage, pictures } = await open();
  stage.show(shotOf(buildAt(0, normal)));
  const [first, ...others] = pictures.filter(({ alpha }) => alpha > 0);
  expect(others).toEqual([]);
  expect(first.picture).toBe(picture);
  expect(first.alpha).toBe(1);
  expect(near(first.corners[0], { x: photo.x * 2, y: photo.y * 2 }, 0.01)).toBe(true);
  expect(near(first.corners[1], { x: (photo.x + photo.width) * 2, y: (photo.y + photo.height) * 2 }, 0.01)).toBe(true);
});

test("looks from straight above, however someone holds it, and says where everything is", async () => {
  const { stage, drawn } = await open();
  const camera = stage.show(shotOf(buildAt(SHOT_MS, normal)))!;
  camera.back.forEach((value, i) => expect(value).toBeCloseTo([0, 1, 0][i]));
  const you = pixelOf(camera, plan.floor.start!);
  expect(colored(drawn, GREY.you).some(({ points }) => near(points[0], you))).toBe(true);
  expect(you.x / 2).toBeGreaterThan(free.x);
  expect(you.x / 2).toBeLessThan(free.x + free.width);
});

test("draws the way from you to the exit, and only as far as it goes", async () => {
  const { stage, drawn } = await open();
  const { line } = buildAt(SHOT_MS, normal).ways[0];
  const ends = (to: number) => {
    const end = { ...buildAt(SHOT_MS, normal), ways: [{ line, from: 0, to }] };
    const camera = stage.show(shotOf(end))!;
    const points = colored(drawn, GREY.wayOut).flatMap((stroke) => stroke.points);
    return { start: points.some((p) => near(p, pixelOf(camera, line.points[0]))), exit: points.some((p) => near(p, pixelOf(camera, line.points.at(-1)!))) };
  };
  expect(ends(1)).toEqual({ start: true, exit: true });
  expect(ends(0.5)).toEqual({ start: true, exit: false });
});

test("on a map without a dot, one follows the mouse to where you might be", async () => {
  const input = INPUTS.find(({ name }) => name.startsWith("first/03"))!;
  const lost = planOf(input);
  const { stage, drawn } = await open({ floor: lost.floor, size: input.size, wave: lost.wave });
  const dotsAt = (mark: XY | null) => {
    const camera = stage.show(shotOf(atRest(lost.ways.normal), { mark }))!;
    return colored(drawn, GREY.you).map(({ points: [at] }) => mark !== null && near(at, pixelOf(camera, mark)));
  };
  expect(dotsAt(null)).toEqual([]);
  expect(dotsAt({ x: 40, y: 50 })).toEqual([true]);
  expect(dotsAt({ x: 43, y: 50 })).toEqual([true]);
});

test("only ways out have the color of the way out, on the photo and on the floor", async () => {
  // Sign 10 has four stairs that nobody is sent to. The hotel has an elevator.
  for (const name of ["first/10", "second/01"]) {
    const input = INPUTS.find((one) => one.name.startsWith(name))!;
    const { floor, ways, wave } = planOf(input);
    const { stage, drawn } = await open({ floor, size: input.size, wave });
    for (const moment of [buildAt(0, { wave, ...ways.normal }), { ...buildAt(SHOT_MS, { wave, ...ways.normal }), ways: [] }]) {
      const camera = stage.show(shotOf(moment))!;
      const others = floor.exits.flatMap((exit, i) => (exit.isWayOut ? [] : [pixelOf(camera, moment.straight === 0 ? floor.seen.exits[i] : exit.at)]));
      expect(others.length).toBeGreaterThan(0);
      const green = colored(drawn, GREY.wayOut).flatMap(({ points }) => points);
      expect(green.length).toBeGreaterThan(0);
      for (const other of others) expect(green.some((p) => near(p, other, 12)), name).toBe(false);
    }
    pens = [];
  }
});

test("nothing has the color of the way out if there is none without stairs", async () => {
  const { stage, drawn } = await open();
  stage.show(shotOf(atRest(plan.stepFree.normal)));
  expect(colored(drawn, GREY.wayOut)).toEqual([]);
  stage.show(shotOf(atRest(plan.ways.normal)));
  expect(colored(drawn, GREY.wayOut).length).toBeGreaterThan(0);
});

test("the wave has its own color, because it also runs where there's no way out", async () => {
  const colors = async (look: Look) => {
    const { stage, drawn } = await open({ look });
    stage.show(shotOf({ ...buildAt(SHOT_MS, normal), glow: 1, wave: plan.wave!.reach / 2 }));
    pens = [];
    return new Set(drawn.flatMap(({ color }) => (typeof color === "string" ? [] : color.stops.map((stop) => stop.slice(0, stop.indexOf(" /"))))));
  };
  expect(await colors({ ...GREY, found: "#112233" })).toEqual(new Set(["rgb(17 34 51"]));
  expect(await colors({ ...GREY, wave: "#ffffff" })).toEqual(new Set(["rgb(255 255 255"]));
});

test("the line can have an edge, so it stands out from everything it crosses", async () => {
  const { stage, drawn } = await open({ look: { ...GREY, lineEdge: "#fefefe" } });
  stage.show(shotOf(atRest(plan.ways.normal)));
  const first = (color: string) => drawn.findIndex((stroke) => stroke.what === "stroke" && stroke.color === color && stroke.points.length >= 2 && stroke.alpha === 1 && stroke.width! > GREY.lineWidth - 0.01);
  const [edge, line] = [first("#fefefe"), first(GREY.wayOut)];
  expect(edge).toBeGreaterThan(-1);
  expect(edge).toBeLessThan(line); // So the line lies on top of it.
  expect(drawn[edge].width!).toBeGreaterThan(drawn[line].width! + 0.1);
  expect(drawn[edge].points).toEqual(drawn[line].points);
});

test("a closed exit can have its own color, if only the barrier should have the one for blocked", async () => {
  const { stage, drawn } = await open({ look: { ...GREY, closed: "#556677" } });
  stage.show(shotOf({ ...buildAt(SHOT_MS, normal), ways: [], light: {}, closed: { [plan.ways.normal.exit!]: 1 } }));
  expect(colored(drawn, "#556677")).toHaveLength(1);
  expect(colored(drawn, GREY.blocked)).toEqual([]);
});

test("an exit that is closed isn't the color of the way out anymore", async () => {
  const { stage, drawn } = await open();
  const end = buildAt(SHOT_MS, normal);
  const count = (closed: number) => {
    stage.show(shotOf({ ...end, ways: [], light: {}, closed: { [plan.ways.normal.exit!]: closed } }));
    return [colored(drawn, GREY.wayOut).length, colored(drawn, GREY.blocked).length];
  };
  const [open_, closed] = [count(0), count(1)];
  expect(closed[0]).toBe(open_[0] - 1);
  expect(closed[1]).toBe(open_[1] + 1);
});

test("something in the way stands where it belongs", async () => {
  const { stage, drawn } = await open();
  const end = buildAt(SHOT_MS, normal);
  const blockage = plan.ways.blocked.blockage!;
  const camera = stage.show(shotOf({ ...end, blockages: [{ blockage, amount: 1 }] }))!;
  const [stripes, { points }] = colored(drawn, GREY.blocked);
  expect(stripes.points.length).toBeGreaterThan(8);
  const middle = { x: points.reduce((sum, { x }) => sum + x, 0) / points.length, y: points.reduce((sum, { y }) => sum + y, 0) / points.length };
  expect(near(middle, pixelOf(camera, blockage.at), 8)).toBe(true);
  // From one corner to the other it's as wide as the barrier, and a bit for how thick it is.
  const unit = distance(pixelOf(camera, blockage.at), pixelOf(camera, { x: blockage.at.x + 1, y: blockage.at.y }));
  expect(distance(points[0], points[1]) / unit).toBeCloseTo(Math.hypot(blockage.wide, BARRIER.thick));
});

test("on the photo a way out is a square and you are a circle, so it isn't only their color", async () => {
  const { stage, drawn } = await open();
  const camera = stage.show(shotOf(buildAt(0, normal)))!;
  const { seen, exits } = plan.floor;
  const shapes = (color: string, at: XY) => colored(drawn, color).filter(({ what, points }) => what === "fill" && near({ x: (points[0].x + points.at(-1)!.x) / 2, y: (points[0].y + points.at(-1)!.y) / 2 }, pixelOf(camera, at), 16)).map(({ points }) => points.length);
  const ways = exits.flatMap(({ isWayOut }, i) => (isWayOut ? [seen.exits[i]] : []));
  expect(ways).toHaveLength(2);
  for (const at of ways) expect(shapes(GREY.wayOut, at)).toEqual([2]); // Two corners are a square for this pen, one point is a circle.
  expect(shapes(GREY.you, seen.start!)).toEqual([1]);
});

test("a picked step stays as wide as it is. The rest gets thin, but keeps its color", async () => {
  const { stage, drawn } = await open();
  const way = plan.ways.normal.way!;
  const lines = (amount: number) => {
    const camera = stage.show(shotOf(atRest(plan.ways.normal), { step: { from: 10, to: 30, amount } }))!;
    const unit = distance(pixelOf(camera, { x: 0, y: 0 }), pixelOf(camera, { x: 1, y: 0 }));
    const starts = [way.points[0], alongLine(way, 10).at].map((at) => pixelOf(camera, at));
    return drawn.filter(({ what, points }) => what === "stroke" && points.length >= 2 && starts.some((at) => near(points[0], at)) && distance(points[0], points.at(-1)!) > 15 * unit)
      .map(({ color, width, points }) => ({ color, width: width!, long: Math.round(distance(points[0], points.at(-1)!) / unit) }));
  };
  const [[whole], [rest, step]] = [lines(0), lines(1)];
  expect(whole).toMatchObject({ color: GREY.wayOut, width: expect.closeTo(GREY.lineWidth) });
  expect(step).toMatchObject({ color: GREY.wayOut, width: expect.closeTo(GREY.lineWidth), long: 20 });
  expect(rest.color).toBe(GREY.wayOut);
  expect(rest.width / step.width).toBeCloseTo(THIN);
  expect(rest.long).toBeGreaterThanOrEqual(whole.long);
});

test("the rooms' numbers lie in their rooms, in the page's own font", async () => {
  const numbers = numbersOn(plan, (wall) => wall);
  const { stage, drawn } = await open({ look: { ...GREY, numbers: "#222233" }, numbers, font: { weight: "600", family: "Afacad" } });
  const camera = stage.show(shotOf(buildAt(SHOT_MS, normal)))!;
  const written = drawn.filter(({ what }) => what.startsWith("text"));
  expect(written.map(({ what }) => what)).toEqual(numbers.map(({ text }) => `text ${text} in 600 100px Afacad`));
  expect(written.every(({ color, alpha }) => color === "#222233" && alpha === 1)).toBe(true);
  written.forEach(({ points: [at] }, i) => expect(near(at, pixelOf(camera, numbers[i].at))).toBe(true));
  stage.show(shotOf(buildAt(0, normal)));
  expect(drawn.some(({ what, alpha }) => what.startsWith("text") && alpha > 0)).toBe(false);
});

test("where a way out ends at stairs, there are steps", async () => {
  const { stage, drawn } = await open({ look: { ...GREY, stairs: "#123456" } });
  const camera = stage.show(shotOf(buildAt(SHOT_MS, normal)))!;
  const steps = plan.floor.exits.flatMap((exit) => stepsOf(exit, plan.floor));
  expect(steps.length).toBeGreaterThanOrEqual(8); // The hotel has two stairwells.
  const lines = colored(drawn, "#123456");
  expect(lines).toHaveLength(steps.length);
  lines.forEach(({ points: [a, b] }, i) => expect(near(a, pixelOf(camera, steps[i].a)) && near(b, pixelOf(camera, steps[i].b))).toBe(true));
  stage.show(shotOf(buildAt(0, normal)));
  expect(colored(drawn, "#123456")).toEqual([]); // On the photo they're printed.
});

test("the hallways can have their own color", async () => {
  const { stage, drawn } = await open({ look: { ...GREY, hall: "#ccddee" } });
  const camera = stage.show(shotOf(buildAt(SHOT_MS, normal)))!;
  const [shape] = colored(drawn, "#ccddee");
  const you = pixelOf(camera, plan.floor.start!);
  expect(Math.min(...shape.points.map((p) => Math.hypot(p.x - you.x, p.y - you.y)))).toBeLessThan(2 * 2.2 * Math.hypot(...Object.values(pixelOf(camera, { x: 1, y: 0 })).map((value, i) => value - Object.values(pixelOf(camera, { x: 0, y: 0 }))[i])));
});

test("folds back into the same photo, with the way still on it", async () => {
  const { stage, drawn, pictures } = await open();
  stage.show(shotOf(foldAt(1, buildAt(SHOT_MS, normal))));
  const shown = pictures.filter(({ alpha }) => alpha > 0);
  expect(shown.map(({ picture: one }) => one)).toEqual([picture]);
  expect(near(shown[0].corners[0], { x: photo.x * 2, y: photo.y * 2 }, 0.01)).toBe(true);
  expect(colored(drawn, GREY.wayOut).length).toBeGreaterThan(0);
});

test("the room gets darker, the way doesn't", async () => {
  const { stage, drawn } = await open();
  const end = buildAt(SHOT_MS, normal);
  stage.show(shotOf(end, { dim: 1 }));
  const dark = drawn.findIndex(({ what }) => what === "source-atop");
  expect(drawn[dark].alpha).toBeCloseTo(0.6);
  expect(drawn.slice(0, dark).some(({ color }) => color === GREY.wallTop)).toBe(true);
  expect(drawn.slice(0, dark).some(({ color }) => color === GREY.wayOut)).toBe(false);
  expect(drawn.slice(dark).some(({ color }) => color === GREY.wayOut)).toBe(true);
});

test.each(INPUTS.map((input) => [input.name, input] as const))("draws %s at every moment", async (_, input) => {
  const { floor, wave, ways } = planOf(input);
  const look = { ...GREY, swing: "#333333" };
  const { stage, drawn } = await open({ floor, size: input.size, wave, look });
  for (const ms of [0, 500, 1000, 1800, BUILD_MS + 600, SHOT_MS]) {
    const moment = buildAt(ms, { wave, ...ways.normal });
    const { blockage } = ways.blocked;
    expect(stage.show(shotOf({ ...moment, blockages: blockage && ms === SHOT_MS ? [{ blockage, amount: 0.5 }] : [] }, { step: { from: 1, to: 4, amount: 1 }, flow: 2.5 }))).not.toBeNull();
    for (const { points, alpha } of drawn) {
      expect(alpha).toBeGreaterThanOrEqual(0);
      for (const { x, y } of points) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
  }
});

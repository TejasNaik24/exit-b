import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { ALL } from "../sign/fixtures/readings";
import { buildFloor } from "./build";
import { behindTop, between, closeUp, cornersOf, edgesOf, fitCamera, floorAt, photoBox, project, zoomAt } from "./camera";
import type { Camera, Rect, Size, View, XYZ } from "./types";

const HOME: View = { turn: 0, tilt: 0.8, zoom: 1, focus: { x: 0, y: 0 } };

const screens: { screen: Size; free: Rect }[] = [
  { screen: { width: 1440, height: 900 }, free: { x: 420, y: 72, width: 1020, height: 828 } },
  { screen: { width: 1024, height: 768 }, free: { x: 0, y: 64, width: 624, height: 704 } },
  { screen: { width: 390, height: 844 }, free: { x: 0, y: 56, width: 390, height: 430 } },
  { screen: { width: 320, height: 568 }, free: { x: 8, y: 60, width: 304, height: 240 } },
];
const turns = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);
const tilts = [0, 0.5, 0.9, 1.2];

const box = (width: number, depth: number, height: number): XYZ[] =>
  [0, width].flatMap((x) => [0, height].flatMap((y) => [0, depth].map((z): XYZ => [x, y, z])));
const buildings = [box(120, 45, 4), box(45, 120, 4), box(100, 100, 8), box(100, 28, 3)];

const every = (run: (points: XYZ[], view: View, screen: Size, free: Rect) => void) => {
  for (const points of buildings)
    for (const { screen, free } of screens)
      for (const turn of turns) for (const tilt of tilts) run(points, { ...HOME, turn, tilt }, screen, free);
};

describe("fitCamera", () => {
  test("shows everything inside the free space, as big as possible", () => {
    every((points, view, screen, free) => {
      const camera = fitCamera(points, view, screen, free);
      const at = points.map((p) => project(camera, p, screen)!);
      const [left, right] = [Math.min(...at.map(({ x }) => x)), Math.max(...at.map(({ x }) => x))];
      const [top, bottom] = [Math.min(...at.map(({ y }) => y)), Math.max(...at.map(({ y }) => y))];
      const edges = [left - free.x, free.x + free.width - right, top - free.y, free.y + free.height - bottom];
      for (const edge of edges) expect(edge).toBeGreaterThan(-1e-6);
      // It touches left and right, or top and bottom.
      expect(Math.min(edges[0] + edges[1], edges[2] + edges[3])).toBeLessThan(1e-6);
    });
  });

  test("puts every point on the same pixel as three's own camera", () => {
    every((points, view, screen, free) => {
      const camera = fitCamera(points, view, screen, free);
      const three = threeCamera(camera, screen);
      for (const [x, y, z] of points) {
        const there = new Vector3(x, y, z).project(three);
        const here = project(camera, [x, y, z], screen)!;
        expect(here.x).toBeCloseTo(((there.x + 1) / 2) * screen.width, 6);
        expect(here.y).toBeCloseTo(((1 - there.y) / 2) * screen.height, 6);
      }
    });
  });

  test("puts a photo seen from straight above where the browser puts the picture", () => {
    const photo = { width: 1600, height: 900 };
    for (const { screen, free } of screens) {
      const camera = fitCamera(cornersOf(photo), { ...HOME, tilt: 0 }, screen, free);
      // The same as object-fit: contain.
      const scale = Math.min(free.width / photo.width, free.height / photo.height);
      const left = free.x + (free.width - photo.width * scale) / 2;
      const top = free.y + (free.height - photo.height * scale) / 2;
      const first = project(camera, [0, 0, 0], screen)!;
      const last = project(camera, [photo.width, 0, photo.height], screen)!;
      expect([first.x, first.y, last.x, last.y]).toEqual(
        [left, top, left + photo.width * scale, top + photo.height * scale].map((value) => expect.closeTo(value, 6)),
      );
    }
  });

  test("doesn't come closer while turning than it is at home", () => {
    const [{ screen, free }] = screens;
    const size = (camera: Camera) => camera.position.reduce((sum, value, i) => sum + value * camera.back[i], 0);
    const home = size(fitCamera(buildings[1], HOME, screen, free));
    for (const turn of turns) {
      expect(size(fitCamera(buildings[1], { ...HOME, turn }, screen, free, HOME))).toBeGreaterThan(home - 1e-9);
    }
    expect(Math.min(...turns.map((turn) => size(fitCamera(buildings[1], { ...HOME, turn }, screen, free))))).toBeLessThan(home);
  });

  test("gives finite numbers for a single point and for no free space", () => {
    const numbers = (camera: Camera) => [...camera.position, ...camera.right, ...camera.up, camera.fov, ...camera.offset];
    const { screen } = screens[0];
    for (const value of numbers(fitCamera([[5, 0, 5]], HOME, screen, screens[0].free))) expect(Number.isFinite(value)).toBe(true);
    for (const value of numbers(fitCamera(buildings[0], HOME, screen, { x: 0, y: 0, width: 0, height: 0 }))) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});

describe("photoBox", () => {
  test("is as big as fits, in the middle, with the photo's exact proportions, and starts on a whole pixel", () => {
    for (const photo of [{ width: 1600, height: 900 }, { width: 1200, height: 1600 }, { width: 800, height: 416 }]) {
      for (const free of [{ x: 24, y: 72.5, width: 992, height: 780 }, { x: 8, y: 52, width: 374.4, height: 420.64 }]) {
        const { x, y, width, height } = photoBox(photo, free);
        expect([x % 1, y % 1]).toEqual([0, 0]);
        expect(width / height).toBeCloseTo(photo.width / photo.height, 10);
        expect(Math.min(free.width - width, free.height - height)).toBeLessThan(2);
        expect(Math.abs(2 * x + width - 2 * free.x - free.width)).toBeLessThan(3);
        expect(Math.abs(2 * y + height - 2 * free.y - free.height)).toBeLessThan(3);
        expect(x >= free.x && y >= free.y && x + width <= free.x + free.width && y + height <= free.y + free.height).toBe(true);
      }
    }
  });
});

describe("between", () => {
  const { screen, free } = screens[0];
  const photo = fitCamera(cornersOf({ width: 140, height: 90 }), { ...HOME, tilt: 0 }, screen, { x: 100, y: 100, width: 1240, height: 700 });
  const floor = fitCamera(buildings[0], { ...HOME, tilt: 0 }, screen, free);
  const places: XYZ[] = [[0, 0, 0], [60, 0, 20], [120, 0, 45]];
  const at = (share: number) => places.map((p) => project(between(photo, floor, share, screen), p, screen)!);

  test("starts exactly at one camera and ends exactly at the other", () => {
    for (const [share, camera] of [[0, photo], [1, floor]] as const) {
      at(share).forEach(({ x, y }, i) => {
        const there = project(camera, places[i], screen)!;
        expect([x, y]).toEqual([expect.closeTo(there.x, 6), expect.closeTo(there.y, 6)]);
      });
    }
  });

  test("gets there in a straight line, at an even pace", () => {
    const [from, half, to] = [at(0), at(0.5), at(1)];
    half.forEach(({ x, y }, i) => {
      expect(x).toBeCloseTo((from[i].x + to[i].x) / 2, 6);
      expect(y).toBeCloseTo((from[i].y + to[i].y) / 2, 6);
    });
  });
});

describe("floorAt", () => {
  test("finds the place on the floor under a pixel", () => {
    every((points, view, screen, free) => {
      const camera = fitCamera(points, view, screen, free);
      for (const place of [{ x: 3, y: 7 }, { x: 40, y: 20 }]) {
        const found = floorAt(camera, project(camera, [place.x, 0, place.y], screen)!, screen)!;
        expect(found.x).toBeCloseTo(place.x, 6);
        expect(found.y).toBeCloseTo(place.y, 6);
      }
    });
  });

  test("is nothing above the horizon", () => {
    const { screen, free } = screens[0];
    const camera = fitCamera(buildings[0], { ...HOME, tilt: 1.4 }, screen, free);
    expect(floorAt(camera, { x: 720, y: -4000 }, screen)).toBeNull();
  });
});

test("behindTop is the place on the floor that the top of a wall covers", () => {
  every((points, view, screen, free) => {
    const camera = fitCamera(points, view, screen, free);
    for (const p of [{ x: 0, y: 0 }, { x: 40, y: 20 }]) {
      const hidden = behindTop(camera, 3, p);
      const [top, floor] = [project(camera, [p.x, 3, p.y], screen)!, project(camera, [hidden.x, 0, hidden.y], screen)!];
      expect(floor.x).toBeCloseTo(top.x, 4);
      expect(floor.y).toBeCloseTo(top.y, 4);
    }
  });
});

describe("zoomAt", () => {
  const { screen, free } = screens[0];
  const size = { width: 120, depth: 45 };
  const fit = (view: View) => fitCamera(buildings[0], view, screen, free);

  test("keeps the place under the pointer where it is", () => {
    let view: View = { ...HOME, turn: 0.4 };
    for (const [pixel, factor] of [[{ x: 800, y: 480 }, 1.7], [{ x: 1100, y: 420 }, 2], [{ x: 900, y: 500 }, 0.8]] as const) {
      const place = floorAt(fit(view), pixel, screen)!;
      view = zoomAt(view, factor, place, size);
      const now = project(fit(view), [place.x, 0, place.y], screen)!;
      expect(now.x).toBeCloseTo(pixel.x, 6);
      expect(now.y).toBeCloseTo(pixel.y, 6);
    }
  });

  test("gets back to seeing everything, without a jump at the end", () => {
    let view = zoomAt(zoomAt(HOME, 3, { x: 100, y: 5 }, size), 1.5, { x: 10, y: 40 }, size);
    let before = fit(view);
    while (view.zoom > 1) {
      view = zoomAt(view, 0.98, { x: 60, y: 20 }, size);
      const now = fit(view);
      const moved = Math.hypot(...now.position.map((value, i) => value - before.position[i]));
      expect(moved).toBeLessThan(6);
      before = now;
    }
    expect(before).toEqual(fit(HOME));
  });

  test("stops at six times", () => {
    expect(zoomAt(HOME, 100, { x: 0, y: 0 }, size).zoom).toBe(6);
  });

  test("stays over the building", () => {
    expect(zoomAt(HOME, 2, { x: 500, y: -90 }, size).focus).toEqual({ x: 120, y: 0 });
  });
});

describe("closeUp", () => {
  const { screen, free } = screens[0];
  const part: XYZ[] = [[40, 0, 10], [70, 0, 10], [55, 0, 30]];

  test("gives the view that shows just these points", () => {
    for (const turn of turns) {
      const view = closeUp(part, buildings[0], { ...HOME, turn }, screen, free);
      expect(view.zoom).toBeGreaterThan(1.5);
      const here = fitCamera(buildings[0], view, screen, free).position;
      fitCamera(part, { ...HOME, turn }, screen, free).position.forEach((value, i) => expect(here[i]).toBeCloseTo(value, 6));
    }
  });

  test("never shows less than everything needs, and never zooms in too far", () => {
    expect(closeUp(buildings[0], buildings[0], HOME, screen, free).zoom).toBe(1);
    expect(closeUp([[60, 0, 20], [60.1, 0, 20]], buildings[0], HOME, screen, free).zoom).toBe(6);
  });
});

test.each(ALL)("$name: the whole floor fits on a computer and a phone", ({ sign, size }) => {
  const floor = buildFloor(sign, size, null);
  const points = edgesOf(floor, 4);
  for (const { screen, free } of screens) {
    for (const turn of turns) {
      const camera = fitCamera(points, { ...HOME, turn }, screen, free);
      const places = [...floor.exits.map(({ at }) => at), ...(floor.start ? [floor.start] : []), ...floor.walls.flatMap(({ a, b }) => [a, b])];
      for (const { x, y } of places) {
        const pixel = project(camera, [x, 0, y], screen)!;
        expect(pixel.x > free.x - 1e-6 && pixel.x < free.x + free.width + 1e-6).toBe(true);
        expect(pixel.y > free.y - 1e-6 && pixel.y < free.y + free.height + 1e-6).toBe(true);
      }
    }
  }
});

/** The way the scene sets it up. */
function threeCamera({ position, right, up, back, fov, offset }: Camera, { width, height }: Size) {
  const camera = new PerspectiveCamera((fov * 180) / Math.PI, width / height, 0.1, 10_000);
  camera.setViewOffset(width, height, offset[0], offset[1], width, height);
  camera.matrixAutoUpdate = false;
  camera.matrix = new Matrix4().makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...back)).setPosition(...position);
  camera.updateMatrixWorld(true);
  return camera;
}

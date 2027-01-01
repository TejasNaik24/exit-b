import { describe, expect, test } from "vitest";
import { cornersOf, fitCamera, floorAt, project } from "../floor/camera";
import type { Rect, Size, View, XY } from "../floor/types";
import { createHand } from "./hand";

const SCREEN: Size = { width: 1440, height: 900 };
const FREE: Rect = { x: 440, y: 50, width: 1000, height: 800 };
const FLOOR = { width: 100, depth: 60 };
const HOME: View = { turn: 0, tilt: 0.58, zoom: 1, focus: { x: 50, y: 30 } };
const MIDDLE: XY = { x: 940, y: 450 };

/** A hand with a screen that draws every 16 ms, like the real one. */
function start({ still = false, home = HOME, from = home }: { still?: boolean; home?: View; from?: View } = {}) {
  const hand = createHand({ home, from, floor: FLOOR, still });
  const cameraOf = (view: View) => fitCamera(cornersOf({ width: FLOOR.width, height: FLOOR.depth }), view, SCREEN, FREE, home);
  let view = from;
  let now = 0;
  let isMoving = false;
  let isCalm = true;
  const frame = (ms = 16) => {
    now += ms;
    ({ view, isMoving, isCalm } = hand.next(ms, { camera: cameraOf(view), screen: SCREEN, free: FREE }));
  };
  return {
    hand,
    frame,
    wait: (ms: number) => void (now += ms),
    get view() { return view; },
    get isMoving() { return isMoving; },
    get isCalm() { return isCalm; },
    rest(frames = 400) {
      for (let i = 0; i < frames && (i === 0 || isMoving); i++) frame();
      expect(isMoving).toBe(false);
    },
    press: (at: XY, id = 1, kind: "mouse" | "touch" = "mouse") => hand.press(id, at, kind, now),
    move: (at: XY, id = 1) => hand.drag(id, at, now),
    release: (id = 1) => hand.release(id, now),
    /** Goes there in a few frames. */
    drag(to: XY, { id = 1, from = MIDDLE, frames = 10 }: { id?: number; from?: XY; frames?: number } = {}) {
      for (let i = 1; i <= frames; i++) {
        hand.drag(id, { x: from.x + ((to.x - from.x) * i) / frames, y: from.y + ((to.y - from.y) * i) / frames }, now);
        frame();
      }
    },
    placeUnder: (at: XY) => floorAt(cameraOf(view), at, SCREEN)!,
    pixelOf: ({ x, y }: XY) => project(cameraOf(view), [x, 0, y], SCREEN)!,
  };
}

const near = (p: XY, q: XY, pixels: number) => expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(pixels);

describe("turning", () => {
  test("the floor follows the hand: the whole width is half a turn", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x + 250, y: MIDDLE.y });
    expect(it.view.turn).toBeCloseTo((-Math.PI * 246) / 1000, 1); // The first 4 pixels don't count.
    expect(it.view.tilt).toBe(HOME.tilt);
  });

  test("pulling it down shows it more from above", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x, y: MIDDLE.y + 100 });
    expect(it.view.tilt).toBeLessThan(HOME.tilt - 0.1);
    expect(it.view.turn).toBe(0);
  });

  test("a click with a shaky hand turns nothing and is no drag", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x + 3, y: MIDDLE.y + 2 }, { frames: 2 });
    expect(it.hand.isDragging()).toBe(false);
    it.release();
    it.rest();
    expect(it.view).toEqual(HOME);
  });

  test("a finger may shake more than a mouse", () => {
    const it = start();
    it.press(MIDDLE, 1, "touch");
    it.drag({ x: MIDDLE.x + 7, y: MIDDLE.y }, { frames: 2 });
    expect(it.hand.isDragging()).toBe(false);
    it.drag({ x: MIDDLE.x + 30, y: MIDDLE.y }, { frames: 2 });
    expect(it.hand.isDragging()).toBe(true);
  });

  test("never goes under the floor or past straight from above", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x, y: MIDDLE.y - 3000 });
    expect(it.view.tilt).toBe(1.2);
    it.drag({ x: MIDDLE.x, y: MIDDLE.y + 3000 }, { from: { x: MIDDLE.x, y: MIDDLE.y - 3000 } });
    expect(it.view.tilt).toBe(0);
  });

  test("a push lets it glide on, and it comes to rest", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x + 200, y: MIDDLE.y });
    it.release();
    const { turn } = it.view;
    it.frame();
    expect(it.view.turn).toBeLessThan(turn);
    it.rest();
    expect(it.view.turn).toBeLessThan(turn - 0.1);
    expect(it.view.turn).toBeGreaterThan(turn - 1.2);
  });

  test("doesn't glide after a pause, or if someone wants less movement", () => {
    const paused = start();
    paused.press(MIDDLE);
    paused.drag({ x: MIDDLE.x + 200, y: MIDDLE.y });
    paused.wait(200); // Nothing moves, so nothing is drawn either.
    const still = start({ still: true });
    still.press(MIDDLE);
    still.drag({ x: MIDDLE.x + 200, y: MIDDLE.y });
    for (const it of [paused, still]) {
      const before = it.view;
      it.release();
      it.rest();
      expect(it.view).toEqual(before);
    }
  });

  test("a hand on it stops the glide", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x + 200, y: MIDDLE.y });
    it.release();
    it.frame();
    it.press(MIDDLE);
    it.frame();
    const before = it.view;
    it.frame();
    expect(it.view).toEqual(before);
  });
});

test("when the browser takes over, it just stays", () => {
  const it = start();
  it.press(MIDDLE, 1, "touch");
  it.drag({ x: MIDDLE.x + 200, y: MIDDLE.y });
  const before = it.view;
  it.hand.cancel();
  expect(it.hand.isDragging()).toBe(false);
  it.rest();
  it.drag({ x: MIDDLE.x + 400, y: MIDDLE.y }); // This finger isn't ours anymore.
  expect(it.view).toEqual(before);
});

describe("zooming", () => {
  test("with the wheel, the place under the pointer stays there", () => {
    const it = start();
    const at = { x: 700, y: 300 };
    const place = it.placeUnder(at);
    it.hand.wheel(at, 0.9);
    it.rest();
    expect(it.view.zoom).toBeCloseTo(Math.exp(0.9), 2);
    near(it.pixelOf(place), at, 0.5);
  });

  test("it arrives softly, and right away with less movement", () => {
    const soft = start();
    soft.hand.wheel(MIDDLE, 0.5);
    for (let i = 0; i < 3; i++) soft.frame();
    expect(soft.view.zoom).toBeGreaterThan(1.05);
    expect(soft.view.zoom).toBeLessThan(1.4);
    const still = start({ still: true });
    still.hand.wheel(MIDDLE, 0.5);
    still.frame();
    expect(still.view.zoom).toBeCloseTo(Math.exp(0.5));
  });

  test("has limits, and all the way out is home again", () => {
    const it = start();
    it.hand.wheel({ x: 700, y: 300 }, 9);
    it.rest();
    expect(it.view.zoom).toBeCloseTo(6);
    it.hand.wheel({ x: 1200, y: 600 }, -9);
    it.rest();
    expect(it.view.zoom).toBe(1);
    expect(it.hand.isHome()).toBe(true);
  });

  test("a wheel turned over the sky zooms too", () => {
    const it = start({ home: { ...HOME, tilt: 1.2 } });
    it.hand.wheel({ x: 940, y: -4000 }, 0.5);
    it.rest();
    expect(it.view.zoom).toBeCloseTo(Math.exp(0.5), 2);
  });

  test("with two fingers, the middle stays between them while they spread and move", () => {
    const it = start();
    const [p, q] = [{ x: 840, y: 400 }, { x: 1040, y: 500 }];
    const place = it.placeUnder(MIDDLE);
    it.press(p, 1, "touch");
    it.press(q, 2, "touch");
    it.frame();
    for (let i = 1; i <= 10; i++) {
      it.move({ x: p.x - 10 * i, y: p.y - 5 * i }, 1);
      it.move({ x: q.x + 16 * i, y: q.y + 9 * i }, 2);
      it.frame();
    }
    expect(it.view.zoom).toBeGreaterThan(2);
    expect(it.view.turn).toBe(0);
    near(it.pixelOf(place), { x: MIDDLE.x + 30, y: MIDDLE.y + 20 }, 0.5);
  });

  test("two fingers also move it along, but never off the building", () => {
    const it = start();
    it.hand.wheel(MIDDLE, 1);
    it.rest();
    const place = it.placeUnder(MIDDLE);
    it.press({ x: 900, y: 450 }, 1, "touch");
    it.press({ x: 980, y: 450 }, 2, "touch");
    it.move({ x: 960, y: 420 }, 1);
    it.move({ x: 1040, y: 420 }, 2);
    it.frame();
    near(it.pixelOf(place), { x: 1000, y: 420 }, 0.5);
    for (let i = 1; i <= 40; i++) {
      it.move({ x: 960 + 200 * i, y: 420 }, 1);
      it.move({ x: 1040 + 200 * i, y: 420 }, 2);
      it.frame();
    }
    expect(it.view.focus.x).toBe(0);
    expect(it.view.zoom).toBeCloseTo(Math.E);
  });

  test("nothing jumps when a finger comes or goes", () => {
    const it = start();
    it.press(MIDDLE, 1, "touch");
    it.drag({ x: 1000, y: 450 });
    let before = it.view;
    it.press({ x: 600, y: 200 }, 2, "touch");
    it.frame();
    expect(it.view).toEqual(before);
    it.drag({ x: 500, y: 150 }, { id: 2, from: { x: 600, y: 200 } });
    before = it.view;
    it.release(1);
    it.frame();
    expect(it.view).toEqual(before);
    it.drag({ x: 520, y: 150 }, { id: 2, from: { x: 500, y: 150 } });
    expect(Math.abs(it.view.turn - before.turn)).toBeLessThan(0.1);
  });
});

describe("going home", () => {
  test("two clicks at one spot, the short way around", () => {
    const it = start();
    it.press(MIDDLE);
    it.drag({ x: MIDDLE.x + 1900, y: MIDDLE.y + 60 }); // almost a whole turn
    for (let i = 0; i < 8; i++) it.frame();
    it.release();
    it.hand.wheel({ x: 700, y: 300 }, 1);
    it.rest();
    expect(it.hand.isHome()).toBe(false);
    for (let i = 0; i < 2; i++) {
      it.press(MIDDLE);
      it.frame();
      it.release();
      it.frame();
    }
    let most = 0;
    for (let i = 0; i < 40; i++) {
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(it.view.turn), Math.cos(it.view.turn))));
      it.frame();
    }
    it.rest();
    expect(most).toBeLessThan(0.5);
    expect(it.hand.isHome()).toBe(true);
    expect(it.view).toEqual(HOME);
  });

  test("two slow clicks, or two at different places, aren't a double click", () => {
    const it = start();
    it.hand.step("in");
    it.rest();
    const { view } = it;
    const click = (at: XY) => {
      it.press(at);
      it.frame();
      it.release();
    };
    click(MIDDLE);
    it.frame(400);
    click(MIDDLE);
    it.frame();
    click({ x: MIDDLE.x + 40, y: MIDDLE.y });
    it.rest();
    expect(it.view).toEqual(view);
  });
});

describe("a new floor", () => {
  const home: View = { ...HOME, focus: { x: 20, y: 10 } };
  const from: View = { turn: 0.8, tilt: 0.3, zoom: 3, focus: { x: 70, y: 40 } };

  test("starts where the last one was looked at, and goes home from there", () => {
    const it = start({ home, from });
    expect(it.hand.isHome()).toBe(true); // It's on its way.
    it.frame(1);
    expect(it.view.turn).toBeCloseTo(from.turn, 1);
    expect(it.view.tilt).toBeCloseTo(from.tilt, 1);
    expect(it.view.zoom).toBeCloseTo(from.zoom, 1);
    near(it.view.focus, from.focus, 1);
    it.rest();
    expect(it.view).toEqual(home);
  });

  test("is home at once for someone who wants less movement", () => {
    const it = start({ home, from, still: true });
    it.frame();
    expect(it.view).toEqual(home);
    expect(it.isMoving).toBe(false);
  });
});

describe("with the keyboard", () => {
  test("every key has its own way, and presses add up", () => {
    const it = start();
    for (let i = 0; i < 3; i++) it.hand.step("left");
    it.rest();
    expect(it.view.turn).toBeCloseTo((-3 * Math.PI) / 12);
    it.hand.step("right");
    it.hand.step("up");
    it.hand.step("in");
    it.hand.step("in");
    it.rest();
    expect(it.view.turn).toBeCloseTo((-2 * Math.PI) / 12);
    expect(it.view.tilt).toBeLessThan(HOME.tilt);
    expect(it.view.zoom).toBeCloseTo(1.25 ** 2);
    it.hand.step("home");
    it.rest();
    expect(it.view).toEqual(HOME);
  });

  test("zooms around what's in the middle", () => {
    const it = start();
    const place = it.placeUnder(MIDDLE);
    it.hand.step("in");
    it.rest();
    near(it.pixelOf(place), MIDDLE, 1);
  });

  test("with less movement it's there at once", () => {
    const it = start({ still: true });
    it.hand.step("left");
    it.frame();
    expect(it.view.turn).toBeCloseTo(-Math.PI / 12);
    expect(it.isMoving).toBe(false);
  });
});

test("the small signs can come back before the last bit of movement", () => {
  const it = start();
  it.press(MIDDLE);
  it.drag({ x: MIDDLE.x + 300, y: MIDDLE.y });
  expect(it.isCalm).toBe(false);
  it.frame();
  expect(it.isCalm).toBe(false); // It may go on at any time.
  const calmAfter = () => {
    let frames = 0;
    for (; !it.isCalm; frames++) it.frame();
    return frames * 16;
  };
  it.release();
  it.frame();
  expect(calmAfter()).toBeLessThan(700);
  expect(it.isMoving).toBe(true);
  it.rest();
  it.hand.step("home");
  it.frame();
  it.frame();
  expect(it.isCalm).toBe(false);
  expect(calmAfter()).toBeLessThan(600);
  expect(it.isMoving).toBe(true);
});

test("nothing to do means nothing to draw", () => {
  const it = start();
  it.frame();
  expect(it.isMoving).toBe(false);
  expect(it.view).toEqual(HOME);
  expect(it.hand.isHome()).toBe(true);
});

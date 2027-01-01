import { describe, expect, test } from "vitest";
import { createClock } from "./clock";

/** A browser that paints when the test says so. */
function screen() {
  let next: ((now: number) => void) | null = null;
  return {
    isWaiting: () => next !== null,
    paint(now: number) {
      const run = next;
      next = null;
      run?.(now);
    },
    request: (run: (now: number) => void) => {
      next = run;
      return 1;
    },
    cancel: () => {
      next = null;
    },
  };
}

describe("createClock", () => {
  test("draws once for each time it's woken, no matter how often before the next paint", () => {
    const window = screen();
    let drawn = 0;
    const clock = createClock(() => { drawn++; return false; }, window);
    expect(window.isWaiting()).toBe(false);
    clock.wake();
    clock.wake();
    window.paint(100);
    expect(drawn).toBe(1);
    expect(window.isWaiting()).toBe(false);
  });

  test("keeps going while there's more, and says how much time has passed", () => {
    const window = screen();
    const passed: number[] = [];
    const clock = createClock((_, ms) => { passed.push(ms); return passed.length < 3; }, window);
    clock.wake();
    window.paint(100);
    window.paint(116);
    window.paint(132);
    expect(passed).toEqual([0, 16, 16]);
    expect(window.isWaiting()).toBe(false);
  });

  test("after a pause, no time has passed. And a slow picture never counts for more than 50 ms", () => {
    const window = screen();
    const passed: number[] = [];
    let more = true;
    const clock = createClock((_, ms) => { passed.push(ms); return more; }, window);
    clock.wake();
    window.paint(0);
    window.paint(900);
    more = false;
    window.paint(916);
    clock.wake();
    window.paint(5000);
    expect(passed).toEqual([0, 50, 16, 0]);
  });

  test("rests while nobody can see it, and draws again after", () => {
    const window = screen();
    let drawn = 0;
    const clock = createClock(() => { drawn++; return true; }, window);
    clock.wake();
    window.paint(0);
    clock.rest(true);
    expect(window.isWaiting()).toBe(false);
    clock.wake();
    expect(window.isWaiting()).toBe(false);
    clock.rest(false);
    window.paint(10);
    expect(drawn).toBe(2);
  });

  test("stops for good", () => {
    const window = screen();
    const clock = createClock(() => true, window);
    clock.wake();
    clock.stop();
    expect(window.isWaiting()).toBe(false);
    clock.wake();
    clock.rest(false);
    expect(window.isWaiting()).toBe(false);
  });

  test("can be stopped from inside a drawing", () => {
    const window = screen();
    const clock = createClock(() => { clock.stop(); return true; }, window);
    clock.wake();
    window.paint(0);
    expect(window.isWaiting()).toBe(false);
  });
});

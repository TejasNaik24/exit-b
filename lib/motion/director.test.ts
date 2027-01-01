import { describe, expect, test } from "vitest";
import { buildFloor } from "../floor/build";
import { spreadWave } from "../floor/wave";
import { ALL, reading } from "../sign/fixtures/readings";
import { BUILD_MS, buildAt, foldAt, SHOT_MS, type Shot } from "./build";
import { createDirector, type Director } from "./director";
import { atRest, settleMs, wordsChangeMs } from "./flip";
import { waysOut } from "./ways";

const { sign, size } = reading("second/01");
const floor = buildFloor(sign, size, null);
const { a, b, normal, blocked } = waysOut(sign, size, floor, false);
const shot: Shot = { wave: spreadWave(floor), ...normal };

/** Lets time pass in small steps, as a screen does. */
function pass(director: Director, ms: number) {
  let frame = director.next(0);
  for (let left = ms; left > 0; left -= 16) frame = director.next(Math.min(16, left));
  return frame;
}

describe("waysOut", () => {
  test("knows both ways out of the hotel, and where the first one gets blocked", () => {
    expect(a!.steps.map(({ turn }) => turn)).toEqual(["left", "arrive"]);
    expect(b!.steps.map(({ turn }) => turn)).toEqual(["right", "right", "right", "arrive"]);
    expect(normal).toMatchObject({ exit: a!.destination.id, blockage: null, closed: null });
    expect(blocked).toMatchObject({ exit: b!.destination.id, closed: a!.destination.id });
    expect(blocked.blockage).not.toBeNull();
  });

  test("without stairs, only exits that surely have none are still ways out", () => {
    const unusable = (name: string, noStairs: boolean) => {
      const { sign, size } = reading(name);
      const { normal, blocked } = waysOut(sign, size, buildFloor(sign, size, null), noStairs);
      expect(blocked.unusable).toBe(normal.unusable);
      return normal.unusable;
    };
    for (const name of ["second/01", "first/06", "first/15"]) expect(unusable(name, false)).toEqual([]);
    expect(unusable("second/01", true)).toEqual(["E1", "E2"]);
    expect(unusable("first/06", true)).toEqual(["E5", "E6", "E7"]);
    expect(unusable("first/15", true)).toEqual(["E1", "E2"]); // The sign doesn't say whether these have stairs.
  });

  test.each(ALL)("$name: always has an answer, also without stairs", ({ sign, size }) => {
    const floor = buildFloor(sign, size, null);
    for (const noStairs of [false, true]) {
      const { a, b, normal, blocked } = waysOut(sign, size, floor, noStairs);
      expect(normal.exit).toBe(a?.destination.id ?? null);
      expect(blocked.exit).toBe(b?.destination.id ?? null);
      // Nothing can be blocked where there's no way out. So it's the same answer, and not "no other way out".
      expect(blocked.blockage === null).toBe(a === null);
      expect(blocked === normal).toBe(a === null);
    }
  });
});

describe("createDirector", () => {
  test("says when everything stands still, although the line goes on flowing", () => {
    const director = createDirector(shot, { at: normal });
    expect(pass(director, 1000)).toMatchObject({ isMoving: true, isStill: true });
    director.go(blocked);
    expect(pass(director, settleMs(atRest(normal), blocked) - 50)).toMatchObject({ isMoving: true, isStill: false });
    expect(pass(director, 100)).toMatchObject({ isMoving: true, isStill: true });
    director.fold(true);
    expect(pass(director, 500).isStill).toBe(false);
    const scrolled = createDirector(shot);
    scrolled.seek(1000);
    expect(pass(scrolled, 50).isStill).toBe(true); // It starts there.
    scrolled.seek(2000);
    expect(pass(scrolled, 50).isStill).toBe(false);
  });

  test("waits with the flat photo until the floor is built, then plays the whole shot", () => {
    const director = createDirector(shot);
    expect(pass(director, 5000)).toMatchObject({ moment: buildAt(0, shot), isMoving: false });
    director.build();
    expect(pass(director, 1000)).toMatchObject({ isMoving: true });
    expect(director.next(0).moment).toEqual(buildAt(1000, shot));
    expect(pass(director, SHOT_MS).moment).toEqual(atRest(normal));
  });

  test("says when it looks for the ways out, which is only while the wave runs", () => {
    const director = createDirector(shot);
    expect(pass(director, 500).isFinding).toBe(false);
    director.build();
    expect(pass(director, BUILD_MS - 100).isFinding).toBe(false);
    expect(pass(director, 200).isFinding).toBe(true);
    expect(pass(director, SHOT_MS - BUILD_MS).isFinding).toBe(false);
    // Without a dot there's nowhere to start from.
    const lost = createDirector({ ...shot, wave: null });
    lost.build();
    expect(pass(lost, BUILD_MS + 200).isFinding).toBe(false);
  });

  test("can start with the finished floor, in any state", () => {
    expect(createDirector(shot, { at: blocked }).next(0).moment).toEqual(atRest(blocked));
  });

  test("asked for what it already shows, it just goes on", () => {
    const director = createDirector(shot);
    director.build();
    pass(director, 500);
    director.build();
    director.go({ ...normal });
    director.fold(false);
    director.light(null);
    expect(pass(director, 500).moment).toEqual(buildAt(1000, shot));
    const done = createDirector(shot, { at: normal });
    done.build();
    expect(done.next(0).moment).toEqual(atRest(normal));
  });

  // Without a dot there's no way out either way. But with no stairs, its three stairs aren't ways out anymore.
  test("sees the difference even where neither way leads anywhere", () => {
    const { sign, size } = reading("first/13");
    const floor = buildFloor(sign, size, null);
    const [all, stepFree] = [false, true].map((noStairs) => waysOut(sign, size, floor, noStairs).normal);
    const director = createDirector({ wave: null, ...all }, { at: all });
    director.go(stepFree);
    expect(pass(director, 1000).moment.unusable).toEqual({ S1: 1, S2: 1, S3: 1 });
    director.go(all);
    expect(pass(director, 1000).moment.unusable).toEqual({});
  });

  test("a skip shows the end right away", () => {
    const director = createDirector(shot);
    director.build();
    pass(director, 300);
    director.skip();
    expect(director.next(16).moment).toEqual(atRest(normal));
  });

  test("goes from whatever is on the screen to what the buttons say", () => {
    const director = createDirector(shot);
    director.build();
    director.skip();
    director.next(0);
    director.go(blocked);
    pass(director, 600);
    director.go(normal);
    const before = director.next(0).moment;
    director.go(blocked);
    expect(director.next(0).moment).toEqual(before);
    expect(pass(director, settleMs(before, blocked) + 20).moment).toEqual(atRest(blocked));
  });

  test("pressed during the shot, it skips to the floor first", () => {
    const director = createDirector(shot);
    director.build();
    pass(director, 500);
    director.go(blocked);
    expect(director.next(0).moment).toEqual(atRest(normal));
    expect(pass(director, 2000).moment).toEqual(atRest(blocked));
  });

  test("the words change once the new line is on its way, not when the button is pressed", () => {
    const director = createDirector(shot, { at: normal });
    director.go(blocked);
    const change = wordsChangeMs(atRest(normal), blocked);
    expect(pass(director, change - 20).says).toBe(normal);
    expect(pass(director, 40).says).toBe(blocked);
  });

  test("pressed again before the words have changed, they never do", () => {
    const director = createDirector(shot, { at: normal });
    director.go(blocked);
    expect(pass(director, 300).says).toBe(normal);
    director.go(normal);
    for (let ms = 0; ms < 2000; ms += 100) expect(pass(director, 100).says).toBe(normal);
  });

  test("says when the shot is over", () => {
    const director = createDirector(shot);
    expect(pass(director, 100).isBuilt).toBe(false);
    director.build();
    expect(pass(director, SHOT_MS - 100).isBuilt).toBe(false);
    expect(pass(director, 200).isBuilt).toBe(true);
    const skipped = createDirector(shot);
    skipped.skip();
    expect(skipped.next(0).isBuilt).toBe(true);
  });

  test("folds into the photo and back, and can turn around halfway", () => {
    const director = createDirector(shot);
    director.build();
    director.skip();
    director.fold(true);
    expect(pass(director, 3000).moment).toEqual(foldAt(1, atRest(normal)));
    director.fold(false);
    const half = pass(director, 500).moment;
    expect(half.straight + half.lift).toBeGreaterThan(0);
    director.fold(true);
    expect(director.next(0).moment).toEqual(half);
    director.go(blocked);
    expect(pass(director, 4000).moment).toEqual(foldAt(1, atRest(blocked)));
  });

  test("lights one step softly, and lets it go again", () => {
    const director = createDirector(shot);
    director.build();
    director.skip();
    expect(director.next(0).step).toBeNull();
    director.light([10, 30]);
    const soon = pass(director, 48).step!;
    expect(soon).toMatchObject({ from: 10, to: 30 });
    expect(soon.amount).toBeGreaterThan(0);
    expect(soon.amount).toBeLessThan(1);
    expect(pass(director, 400).step).toEqual({ from: 10, to: 30, amount: 1 });
    director.light(null);
    expect(pass(director, 400).step).toBeNull();
  });

  test("the pattern on the line moves toward the exit, and rests after a while", () => {
    const director = createDirector(shot);
    director.build();
    director.skip();
    const first = pass(director, 100).flow;
    expect(pass(director, 1000).flow).toBeGreaterThan(first);
    expect(pass(director, 15_000).isMoving).toBe(false);
    director.go(blocked);
    expect(pass(director, 3000)).toMatchObject({ isMoving: true });
  });

  test("told again that no step is lit, the resting line stays at rest", () => {
    const director = createDirector(shot, { at: normal });
    expect(pass(director, 11_000).isMoving).toBe(false);
    director.light(null);
    director.fold(false);
    expect(director.next(0).isMoving).toBe(false);
  });

  describe("on a page that moves it by scrolling", () => {
    /** Says the same for every picture, as the page does. */
    const scroll = (director: Director, to: number, ms: number) => {
      let frame = director.next(0);
      for (let left = ms; left > 0; left -= 16) {
        director.seek(to);
        frame = director.next(Math.min(16, left));
      }
      return frame;
    };

    test("follows both ways, and rests when the page rests", () => {
      const director = createDirector(shot);
      expect(scroll(director, 0, 100)).toMatchObject({ moment: buildAt(0, shot), isPhoto: true, isMoving: false });
      expect(scroll(director, 1000, 1000)).toMatchObject({ moment: buildAt(1000, shot), isPhoto: false, isBuilt: false, isMoving: false });
      expect(scroll(director, 400, 1000).moment).toEqual(buildAt(400, shot));
      expect(scroll(director, 0, 1000)).toMatchObject({ moment: buildAt(0, shot), isPhoto: true });
    });

    test("opened in the middle of the page, it's there right away", () => {
      const director = createDirector(shot);
      director.seek(2000);
      expect(director.next(0).moment).toEqual(buildAt(2000, shot));
      const below = createDirector(shot);
      below.go(blocked);
      below.seek(SHOT_MS);
      expect(below.next(0).isBuilt).toBe(true);
      expect(scroll(below, SHOT_MS, 2000).moment).toEqual(atRest(blocked));
    });

    test("a wheel that jumps doesn't make the floor jump", () => {
      const director = createDirector(shot);
      scroll(director, 0, 100);
      director.seek(1300);
      let before = director.next(0).moment.straight;
      for (let i = 0; i < 60; i++) {
        const { moment: { straight }, isMoving } = director.next(16);
        expect(straight).toBeGreaterThanOrEqual(before);
        expect(straight - before).toBeLessThan(0.35);
        if (straight < 1) expect(isMoving).toBe(true);
        before = straight;
      }
      expect(before).toBe(1);
    });

    test("at the end the floor stands, and the buttons work", () => {
      const director = createDirector(shot);
      expect(scroll(director, SHOT_MS, 2000)).toMatchObject({ moment: atRest(normal), isBuilt: true });
      director.go(blocked);
      expect(scroll(director, SHOT_MS, 2000)).toMatchObject({ moment: atRest(blocked), says: blocked });
    });

    test("scrolled back up from the blocked floor, it shows the shot. Down again, it's blocked again", () => {
      const director = createDirector(shot);
      scroll(director, SHOT_MS, 2000);
      director.go(blocked);
      scroll(director, SHOT_MS, 2000);
      expect(scroll(director, 2000, 1000)).toMatchObject({ moment: buildAt(2000, shot), says: normal, isBuilt: false });
      expect(scroll(director, SHOT_MS, 4000)).toMatchObject({ moment: atRest(blocked), says: blocked });
    });

    test("a button pressed on the way only counts once the floor stands", () => {
      const director = createDirector(shot);
      scroll(director, 2000, 1000);
      director.go(blocked);
      expect(scroll(director, 2000, 500)).toMatchObject({ moment: buildAt(2000, shot), says: normal });
      director.go(normal);
      expect(scroll(director, SHOT_MS, 2500).moment).toEqual(atRest(normal));
    });

    test("with reduced motion it jumps", () => {
      const director = createDirector(shot, { still: true });
      director.seek(BUILD_MS);
      expect(director.next(0)).toMatchObject({ moment: buildAt(BUILD_MS, shot), isMoving: false });
      director.seek(SHOT_MS);
      expect(director.next(0)).toMatchObject({ moment: atRest(normal), isBuilt: true, isMoving: false });
    });
  });

  test("with reduced motion everything is at its end right away, and nothing moves", () => {
    const director = createDirector(shot, { still: true });
    director.build();
    const still = { flow: 0, isPhoto: false, isFinding: false, isBuilt: true, isMoving: false, isStill: true };
    expect(director.next(0)).toEqual({ moment: atRest(normal), step: null, says: normal, ...still });
    director.go(blocked);
    director.light([0, 5]);
    expect(director.next(0)).toEqual({ moment: atRest(blocked), step: { from: 0, to: 5, amount: 1 }, says: blocked, ...still });
    director.fold(true);
    expect(director.next(0).moment).toEqual(foldAt(1, atRest(blocked)));
  });
});

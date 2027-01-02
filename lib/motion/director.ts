import { BUILD_MS, buildAt, foldAt, SHOT_MS, type Shot } from "./build";
import { part, soft } from "./ease";
import { atRest, darkMs, type Rest, settleAt, settleMs, wordsChangeMs } from "./flip";
import type { Moment } from "./moment";

// Decides what the floor shows, and when. It counts its own time, so while nobody is looking, nothing goes on.

/** What the scene needs for one picture. */
export type Frame = {
  moment: Moment;
  /** The part of the way that is lit, as distances walked. */
  step: { from: number; to: number; amount: number } | null;
  /** How far the pattern on the lines has moved, in floor units. */
  flow: number;
  /** What the words should be about. They change a moment after the button is pressed, once you have seen why. */
  says: Rest;
  /** Nothing has moved yet, so it looks exactly like the normal picture. */
  isPhoto: boolean;
  /** The floor stands, and the wave runs through the hallways to find the ways out. */
  isFinding: boolean;
  /** The shot is over, and the floor stands. */
  isBuilt: boolean;
  /** Whether another picture is needed after this one. */
  isMoving: boolean;
  /** Everything is where it belongs. At most the pattern on the lines still moves. */
  isStill: boolean;
};

export type Director = {
  /** Plays the shot from the flat photo to the finished floor. Before that, the photo just lies there. */
  build(): void;
  /** Shows the end of the shot right away. */
  skip(): void;
  /**
   * Goes to this point of the shot, for a page that moves it by scrolling. Call it for every picture. At the end the floor
   * stands, and the buttons decide. Until then, what they say has to wait.
   */
  seek(ms: number): void;
  /** Goes to another way out, from whatever is on the screen. Returns how long it takes until the old light is gone. */
  go(rest: Rest): number;
  /** Someone is still busy with it, so the light keeps moving along the strip. */
  touch(): void;
  /** Folds the floor into the photo, or back out of it. */
  fold(isPhoto: boolean): void;
  light(step: [from: number, to: number] | null): void;
  /** The next picture, this many ms after the last one. */
  next(passed: number): Frame;
};

const FOLD_MS = 1600;
const LIGHT_MS = 180;
const FLOW = 8; // Floor units per second.
const FLOW_MS = 10_000; // Then the line rests. A floor that nobody touches shouldn't cost any battery.
const FLOW_FADE_MS = 1500;
const SEEK_MS = 90; // A wheel jumps, and the floor is heavy. So it follows a little later. This is the time for two thirds of the way.
const CLOSE = 4; // ms of the shot. Nobody sees less than that.

type Options = {
  /** For people who want no movement: everything jumps to its end. */
  still?: boolean;
  /** Starts with the finished floor, showing this. */
  at?: Rest;
};

export function createDirector(shot: Shot, { still = false, at }: Options = {}): Director {
  let now = 0;
  let began = 0;
  let touched = 0;
  let flow = 0;
  let state: "photo" | "shot" | "sought" | "floor" = at ? "floor" : "photo";
  const normal: Rest = { way: shot.way, exit: shot.exit, blockage: null, closed: null, unusable: shot.unusable };
  let to: Rest = at ?? normal;
  let from: Moment = atRest(to);
  let said = to;
  let sought = { ms: 0, goal: 0, wish: to };
  let range: [number, number] = [0, 0];
  const folded = slider(still ? 0 : FOLD_MS);
  const lit = slider(still ? 0 : LIGHT_MS);

  const says = () => (state === "floor" && now - began < wordsChangeMs(from, to) ? said : to);
  const settle = (rest: Rest) => {
    said = still ? rest : says();
    from = still ? atRest(rest) : state === "floor" ? settleAt(from, to, now - began) : atRest(to);
    [to, state, began, touched] = [rest, "floor", now, now];
  };

  return {
    build() {
      if (state !== "photo") return;
      if (still) return settle(to);
      [state, began, touched] = ["shot", now, now + SHOT_MS];
    },
    skip: () => {
      if (state !== "floor") settle(to);
    },
    seek(ms) {
      const goal = Math.min(SHOT_MS, Math.max(0, ms));
      if (state === "floor" && goal === SHOT_MS) return;
      if (state !== "sought") {
        // The first picture of all doesn't have to come from anywhere.
        sought = { ms: state === "floor" ? SHOT_MS : state === "shot" ? now - began : goal, goal: -1, wish: to };
        [state, to] = ["sought", normal];
      }
      if (goal !== sought.goal) touched = now;
      sought.goal = goal;
    },
    go(rest) {
      if (state === "sought") sought.wish = rest;
      else if (!isSame(rest, to)) settle(rest);
      return still || state !== "floor" ? 0 : Math.max(0, darkMs(from, to) - (now - began));
    },
    touch() {
      touched = now;
    },
    fold(isPhoto) {
      if (isPhoto === folded.isOn()) return;
      if (state !== "floor") settle(to);
      folded.to(Number(isPhoto));
      touched = now;
    },
    light(step) {
      if (!step && !lit.isOn()) return;
      if (step) range = step;
      lit.to(Number(step !== null));
      touched = now;
    },
    next(passed) {
      now += passed;
      if (state === "sought") {
        const left = (sought.goal - sought.ms) * (still ? 0 : Math.exp(-passed / SEEK_MS));
        sought.ms = Math.abs(left) < CLOSE ? sought.goal : sought.goal - left;
        if (sought.ms === SHOT_MS) {
          settle(normal);
          if (!isSame(sought.wish, normal)) settle(sought.wish);
        }
      }
      const share = folded.pass(passed);
      const amount = soft(lit.pass(passed));
      const ms = state === "photo" ? 0 : state === "sought" ? sought.ms : now - began;
      const isBusy = (state === "shot" && ms < SHOT_MS) || (state === "sought" && ms !== sought.goal) || (state === "floor" && ms < settleMs(from, to)) || folded.isMoving() || lit.isMoving();
      const isFlowing = state !== "photo" && (state !== "sought" || ms > BUILD_MS); // Before that, there's no line yet.
      const speed = still || !isFlowing ? 0 : 1 - soft(part(now - touched, FLOW_MS - FLOW_FADE_MS, FLOW_MS));
      flow += (speed * FLOW * passed) / 1000;
      const moment = state === "floor" ? foldAt(share, settleAt(from, to, ms)) : buildAt(ms, shot);
      return {
        moment,
        step: amount > 0 ? { from: range[0], to: range[1], amount } : null,
        flow,
        says: says(),
        isPhoto: state !== "floor" && ms === 0,
        isFinding: state !== "floor" && shot.wave !== null && ms >= BUILD_MS && ms < SHOT_MS,
        isBuilt: state === "floor" || (state === "shot" && ms >= SHOT_MS),
        isMoving: !still && (isBusy || speed > 0),
        isStill: still || !isBusy,
      };
    },
  };
}

const isSame = (p: Rest, q: Rest) =>
  p.way === q.way && p.exit === q.exit && p.blockage === q.blockage && p.closed === q.closed && p.unusable === q.unusable && p.lead === q.lead && p.join === q.join;

/** A share that runs to its goal at a steady speed, so it can turn around at any time. */
function slider(ms: number) {
  let [value, goal] = [0, 0];
  return {
    to(next: number) {
      goal = next;
      if (ms === 0) value = goal;
    },
    pass(passed: number) {
      if (ms > 0) value = goal > value ? Math.min(goal, value + passed / ms) : Math.max(goal, value - passed / ms);
      return value;
    },
    isOn: () => goal === 1,
    isMoving: () => value !== goal,
  };
}

import { floorAt, MAX_ZOOM, moveOver, zoomAt } from "../floor/camera";
import { distance, mix } from "../floor/geometry";
import type { Camera, Rect, Size, View, XY } from "../floor/types";

// Turning and zooming by hand. A hand moves the floor. A key moves you around it.

export type HandStep = "left" | "right" | "up" | "down" | "in" | "out" | "home";

export type Hand = {
  /** `at` is in screen pixels, `now` in ms, like everything here. */
  press(id: number, at: XY, kind: "mouse" | "touch", now: number): void;
  drag(id: number, at: XY, now: number): void;
  release(id: number, now: number): void;
  /** The browser took the fingers away. */
  cancel(): void;
  /** `amount` is how much closer, as a logarithm. So as much out as in ends where it began. */
  wheel(at: XY, amount: number): void;
  step(to: HandStep): void;
  isDragging(): boolean;
  isHome(): boolean;
  view(): View;
  /** One more picture. `passed` is the time since the last one, and `seen` what was on it. `isCalm` comes a bit before the movement ends. */
  next(passed: number, seen: { camera: Camera; screen: Size; free: Rect }): { view: View; isMoving: boolean; isCalm: boolean };
};

type Finger = {
  from: XY;
  at: XY;
  /** Where it was in the last picture. */
  was: XY;
  slack: number;
  pressed: number;
  isDragging: boolean;
  isClick: boolean;
  trail: { at: XY; now: number }[];
};
type Spring = { at: number; goal: number; speed: number };

const MAX_TILT = 1.2; // Lower than that, the walls hide the floor.
const CLOSEST = Math.log(MAX_ZOOM);
const SLACK = { mouse: 4, touch: 8 }; // Pixels. No hand is perfectly still.
const DOUBLE = { ms: 300, pixels: 24 };
const PUSH = 80; // ms before it lets go. Only they say how hard it was pushed.
const GLIDE = 200; // ms until it's down to about a third of its speed.
const STEP = { turn: Math.PI / 12, tilt: 0.15, zoom: Math.log(1.25) };
const QUICK = 40; // ms, as the pace of a spring. It gets there in about five times that.
const CALM = 90;
const LITTLE = 0.03; // Radians still to go, or 3% of zoom.

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));
const WHOLE = 2 * Math.PI;

/** `from` is where someone looks at it from now. It goes home from there. With `still`, nothing moves by itself. */
export function createHand({ home, from = home, floor, still }: { home: View; from?: View; floor: { width: number; depth: number }; still: boolean }): Hand {
  let view = from.zoom > 1 ? from : { ...from, zoom: 1, focus: home.focus };
  const turn: Spring = { at: from.turn, goal: home.turn, speed: 0 };
  const tilt: Spring = { at: from.tilt, goal: home.tilt, speed: 0 };
  const zoom: Spring = { at: Math.log(view.zoom), goal: 0, speed: 0 };
  const springs = [turn, tilt, zoom];
  let pace = CALM;
  /** The pixel it zooms around. null is the middle. */
  let around: XY | null = null;
  let glide: XY | null = null; // Pixels per ms.
  const fingers = new Map<number, Finger>();
  let clicked: { at: XY; now: number } | null = null;

  const halt = () => {
    glide = null;
    for (const spring of springs) jump(spring, spring.at);
  };
  /** From now on it counts anew. So nothing jumps when another finger comes or goes. */
  const begin = (finger: Finger) => Object.assign(finger, { from: finger.at, was: finger.at, isDragging: false, isClick: false, trail: [] });

  return {
    press(id, at, kind, now) {
      halt();
      for (const other of fingers.values()) begin(other);
      fingers.set(id, { from: at, at, was: at, slack: SLACK[kind], pressed: now, isDragging: false, isClick: fingers.size === 0, trail: [] });
    },
    drag(id, at, now) {
      const finger = fingers.get(id);
      if (!finger) return;
      finger.at = at;
      finger.trail = [...finger.trail.filter((point) => now - point.now <= PUSH), { at, now }];
      const far = distance(finger.from, at);
      if (finger.isDragging || fingers.size > 1 || far <= finger.slack) return;
      finger.was = mix(finger.from, at, finger.slack / far); // It starts from here, not with a jump.
      finger.isDragging = true;
      finger.isClick = false;
    },
    release(id, now) {
      const finger = fingers.get(id);
      if (!finger) return;
      fingers.delete(id);
      if (fingers.size > 0) return fingers.forEach(begin);
      if (finger.isDragging && !still) glide = speedOf(finger, now);
      const isDouble = finger.isClick && clicked && finger.pressed - clicked.now < DOUBLE.ms && distance(clicked.at, finger.at) < DOUBLE.pixels;
      clicked = finger.isClick && !isDouble ? { at: finger.at, now: finger.pressed } : null;
      if (isDouble) this.step("home");
    },
    cancel() {
      fingers.clear();
    },
    wheel(at, amount) {
      pace = QUICK;
      around = at;
      zoom.goal = clamp(zoom.goal + amount, 0, CLOSEST);
    },
    step(to) {
      glide = null;
      pace = to === "home" ? CALM : QUICK;
      around = null;
      if (to === "left") turn.goal -= STEP.turn;
      if (to === "right") turn.goal += STEP.turn;
      if (to === "up") tilt.goal = clamp(tilt.goal - STEP.tilt, 0, MAX_TILT);
      if (to === "down") tilt.goal = clamp(tilt.goal + STEP.tilt, 0, MAX_TILT);
      if (to === "in") zoom.goal = clamp(zoom.goal + STEP.zoom, 0, CLOSEST);
      if (to === "out") zoom.goal = clamp(zoom.goal - STEP.zoom, 0, CLOSEST);
      if (to !== "home") return;
      turn.goal = home.turn + WHOLE * Math.round((turn.at - home.turn) / WHOLE); // The short way around.
      tilt.goal = home.tilt;
      zoom.goal = 0;
    },
    isDragging: () => fingers.size > 1 || [...fingers.values()].some(({ isDragging }) => isDragging),
    isHome: () => zoom.goal === 0 && tilt.goal === home.tilt && (turn.goal - home.turn) % WHOLE === 0,
    view: () => view,

    next(passed, { camera, screen, free }) {
      const under = (pixel: XY) => floorAt(camera, pixel, screen);
      /** All the way across is half a turn. */
      const push = ({ x, y }: XY) => {
        jump(turn, turn.at - (x * Math.PI) / free.width);
        jump(tilt, clamp(tilt.at - (y * Math.PI) / free.width, 0, MAX_TILT));
      };
      const zoomTo = (level: number, place: XY | null) => {
        view = level === 0 ? { ...view, zoom: 1, focus: home.focus } : zoomAt(view, Math.exp(level) / view.zoom, place ?? view.focus, floor);
      };

      const [first, second] = fingers.values();
      if (second) {
        const [from, to] = [under(mix(first.was, second.was, 0.5)), under(mix(first.at, second.at, 0.5))];
        const wider = distance(first.at, second.at) / Math.max(1, distance(first.was, second.was));
        const before = view.zoom;
        jump(zoom, clamp(zoom.at + Math.log(Math.max(0.01, wider)), 0, CLOSEST));
        zoomTo(zoom.at, from);
        if (from && to) view = moveOver(view, from, mix(from, to, before / view.zoom), floor);
      } else if (first?.isDragging) {
        push({ x: first.at.x - first.was.x, y: first.at.y - first.was.y });
      }
      for (const finger of fingers.values()) finger.was = finger.at;

      if (glide) {
        const left = Math.exp(-passed / GLIDE);
        push({ x: glide.x * GLIDE * (1 - left), y: glide.y * GLIDE * (1 - left) });
        glide = Math.hypot(glide.x, glide.y) * left > 0.005 ? { x: glide.x * left, y: glide.y * left } : null;
      }

      const level = zoom.at;
      const isFollowing = springs.map((spring) => (still ? jump(spring, spring.goal) : follow(spring, passed, pace))).includes(true);
      const isMoving = glide !== null || isFollowing;
      const glides = glide ? (Math.hypot(glide.x, glide.y) * GLIDE * Math.PI) / free.width : 0;
      const isCalm = !this.isDragging() && Math.max(glides, ...springs.map((spring) => toGo(spring, pace))) < LITTLE;
      if (!isMoving && fingers.size === 0) jump(turn, turn.at - WHOLE * Math.round(turn.at / WHOLE));
      view = { ...view, turn: turn.at, tilt: tilt.at };
      if (zoom.at !== level) zoomTo(zoom.at, under(around ?? { x: free.x + free.width / 2, y: free.y + free.height / 2 }));
      return { view, isMoving, isCalm };
    },
  };
}

/** How fast a finger was when it let go. Nothing if it had stopped before. */
function speedOf({ trail }: Finger, now: number): XY | null {
  const [first, ...others] = trail.filter((point) => now - point.now <= PUSH);
  const last = others.at(-1);
  if (!last) return null;
  const ms = Math.max(1, now - first.now);
  return { x: (last.at.x - first.at.x) / ms, y: (last.at.y - first.at.y) / ms };
}

function jump(spring: Spring, to: number): false {
  Object.assign(spring, { at: to, goal: to, speed: 0 });
  return false;
}

/** Goes to its goal softly, however often that changes on the way. Returns whether there's more to go. */
function follow(spring: Spring, passed: number, pace: number): boolean {
  const off = spring.at - spring.goal;
  const pull = spring.speed + off / pace;
  const left = Math.exp(-passed / pace);
  spring.at = spring.goal + (off + pull * passed) * left;
  spring.speed = (spring.speed - (pull * passed) / pace) * left;
  return toGo(spring, pace) > 5e-4 || jump(spring, spring.goal);
}

const toGo = ({ at, goal, speed }: Spring, pace: number) => Math.abs(at - goal) + Math.abs(speed) * pace;

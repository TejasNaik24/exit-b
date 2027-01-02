import type { Camera, Size } from "../floor/types";
import { type Clock, createClock } from "../motion/clock";
import { createFlat } from "./flat";
import { createPace } from "./pace";
import { pixelsFor } from "./pixels";
import { probe } from "./probe";
import type { createStage } from "./either";
import type { Play, Shot, Stage } from "./stage";

// There's one stage for the whole site, so going from the landing page to the app doesn't start 3D twice.
// The page that is open decides what's on it.

/** What a page wants to show. */
export type Act = {
  play: Play;
  /** Says what to draw right now, or null for nothing yet. `again` asks for another picture after this one. */
  direct(now: number, passed: number, screen: Size): (Shot & { again: boolean }) | null;
  /** It's drawn. Now the labels can go to their places. null: the graphics chip is gone for now, so there's nothing to see. */
  drawn(camera: Camera | null, shot: Shot, screen: Size): void;
};

export type Theater = {
  /** Gives the theater its place on the page. Returns how to close it. */
  open(host: HTMLElement): () => void;
  /** Takes the stage. `wake` asks for a new picture, `leave` gives the stage back. While the page covers it, nothing is drawn. */
  perform(act: Act): { wake(): void; cover(isCovered: boolean): void; leave(): void };
  /** flat: there's no 3D. This browser can't, it's too slow, the address says ?3d=off, or it didn't come. Then the floor is a plan, seen from above. */
  state(): "waiting" | "ready" | "flat";
  subscribe(listener: () => void): () => void;
};

const PATIENCE = 10_000; // ms. By then the page goes on, with 3D or without.
const AGAIN = 1500; // ms before the second and last try.
const GONE = 3000; // ms. The chip mostly comes back in one second. After this we stop waiting for it.
const SLOW = 40; // ms for one picture. Then it gets fewer pixels. If they come more often than that, nobody asks.
// At night there's more in a picture, and a walk has to be smooth. So it loses pixels earlier, a few at a time. `fits`: a picture that takes this long leaves room for the page.
const NIGHT = { slow: 20, fits: 13, rest: 30_000, sharpness: [2, 1.5, 1] };
const DAY = { slow: SLOW, fits: SLOW, rest: 0, sharpness: [2, 1] };
const TOO_SLOW = 60; // ms for one with few pixels. Then it's a plan.

/** For tests: where the stages come from, and whether this browser can draw in 3D. */
type Parts = { loadStage?: () => Promise<{ createStage: typeof createStage }>; createFlat?: (host: HTMLElement) => Stage; canDraw?: () => boolean };

export function createTheater({ loadStage = () => import("./either"), createFlat: createPlan = createFlat, canDraw = () => probe() === "fine" }: Parts = {}): Theater {
  const listeners = new Set<() => void>();
  let state: ReturnType<Theater["state"]> = "waiting";
  let act: Act | null = null;
  let isLoaded = false;
  let stage: Stage | null = null;
  let clock: Clock | null = null;
  let isCovered = false;
  const look = () => clock?.rest(document.hidden || isCovered);
  let screen: Size = { width: 1, height: 1 };
  let judge: ((shot: Shot) => void) | null = null;
  const pace = createPace();
  const limits = () => (act?.play.isNight ? NIGHT : DAY);

  const become = (next: typeof state) => {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };

  function draw(now: number, passed: number) {
    if (!stage || !act || !isLoaded) return false;
    const shot = act.direct(now, passed, screen);
    if (!shot) return false;
    act.drawn(stage.show(shot), shot, screen);
    const took = pace(now, shot.again);
    if (took !== null && took > limits().slow) judge?.(shot);
    return shot.again;
  }

  async function load() {
    isLoaded = false;
    if (!stage) return;
    if (!act) return stage.clear();
    const [onStage, loading] = [stage, act];
    await onStage.load(loading.play);
    if (stage !== onStage || act !== loading) return;
    isLoaded = true;
    clock?.wake();
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    open(host) {
      const closing = new AbortController();
      const { signal } = closing;
      const ticking = (clock = createClock(draw));
      document.addEventListener("visibilitychange", look, { signal });
      look();

      let exact: Size | null = null;
      let most = Infinity; // Pixels for each one on the page. It gets smaller on a slow computer.
      let askAgain = 0; // Asking takes a moment. So if it isn't the computer that slows the pictures down, we leave it alone for a while.
      const measure = () => {
        const { width, height } = host.getBoundingClientRect();
        screen = { width: Math.max(1, width), height: Math.max(1, height) };
        stage?.resize(screen, devicePixelRatio > most ? pixelsFor(screen, most, null) : pixelsFor(screen, devicePixelRatio, exact));
        // A new size empties the picture, so it has to be drawn again before anyone sees that.
        if (draw(performance.now(), 0)) ticking.wake();
      };
      const sizes = new ResizeObserver(([{ devicePixelContentBoxSize: pixels }]) => {
        exact = pixels ? { width: pixels[0].inlineSize, height: pixels[0].blockSize } : null;
        measure();
      });
      const watch = () => {
        try {
          sizes.observe(host, { box: "device-pixel-content-box" });
        } catch {
          // Safari. There it's the size on the page, and we have to ask when the window moves to a sharper screen.
          sizes.observe(host);
          const ask = () => {
            matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", ask, { once: true, signal });
            measure();
          };
          ask();
        }
      };

      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      let missing: ReturnType<typeof setTimeout> | undefined;
      const chip = {
        onLost() {
          clearTimeout(missing);
          missing = setTimeout(() => void build(), GONE);
          draw(performance.now(), 0);
        },
        onRestored() {
          clearTimeout(missing);
          ticking.wake();
        },
      };
      const isDone = () => signal.aborted || state === "flat";
      /** From now on it stays a plan, even if 3D comes later. Nothing should change under people's hands. */
      function goFlat() {
        if (isDone()) return;
        clearTimeout(missing);
        const old = stage;
        stage = createPlan(host);
        isLoaded = false;
        measure();
        become("flat");
        void load().then(() => old?.dispose()); // So there's always something to see.
      }
      /**
       * The pictures come slowly, and only now we look why. Chrome does that to a page that nobody can see too, down to one picture
       * a second, and still calls it "visible". So what counts is how long the computer works on a picture, not how long the browser waits.
       */
      judge = (shot) => {
        if (state !== "ready" || !stage || performance.now() < askAgain) return;
        const took = stage.cost(shot);
        const { fits, rest, sharpness } = limits();
        const fewer = sharpness.find((each) => each < Math.min(most, devicePixelRatio));
        if (took > fits && fewer !== undefined) {
          most = fewer;
          measure();
        } else if (took > TOO_SLOW) goFlat();
        else askAgain = performance.now() + rest;
      };
      /** Puts up a new stage. If the file doesn't come or the browser has no picture for us, it tries once more. */
      async function build(isLast = false): Promise<void> {
        stage?.dispose();
        stage = null;
        isLoaded = false;
        try {
          const { createStage } = await loadStage();
          if (isDone()) return;
          stage = createStage(host, chip);
        } catch {
          if (isLast) return goFlat();
          await wait(AGAIN);
          return isDone() ? undefined : build(true);
        }
        measure();
        become("ready");
        await load();
      }

      // First the page, then 3D.
      const start = async () => {
        const wish = new URLSearchParams(location.search).get("3d");
        if (wish === "off" || (wish !== "on" && !canDraw())) goFlat();
        else {
          const patience = setTimeout(goFlat, PATIENCE);
          await build();
          clearTimeout(patience);
        }
        if (!signal.aborted) watch();
      };
      const frame = requestAnimationFrame(() => setTimeout(() => signal.aborted || void start()));

      return () => {
        closing.abort();
        cancelAnimationFrame(frame);
        clearTimeout(missing);
        sizes.disconnect();
        ticking.stop();
        judge = null;
        stage?.dispose();
        stage = null;
        isLoaded = false;
        become("waiting");
      };
    },

    perform(next) {
      act = next;
      isCovered = false;
      look();
      void load();
      return {
        wake: () => {
          if (act === next) clock?.wake();
        },
        cover: (covered) => {
          if (act !== next) return;
          isCovered = covered;
          look();
        },
        leave: () => {
          if (act !== next) return;
          act = null;
          isLoaded = false;
          queueMicrotask(() => act ?? load()); // If another one takes over in the same moment, this picture stays until that one is there.
        },
      };
    },
  };
}

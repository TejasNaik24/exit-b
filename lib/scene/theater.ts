import type { Camera, Size } from "../floor/types";
import { type Clock, createClock } from "../motion/clock";
import { probe } from "./probe";
import type { Play, Shot, Stage } from "./stage";

// There's one stage for the whole site, so going from the landing page to the app doesn't start 3D twice.
// The page that is open decides what's on it.

/** What a page wants to show. */
export type Act = {
  play: Play;
  /** Says what to draw right now, or null for nothing yet. `again` asks for another picture after this one. */
  direct(now: number, passed: number, screen: Size): (Shot & { again: boolean }) | null;
  /** It's drawn. Now the labels can go to their places. */
  drawn(camera: Camera, shot: Shot, screen: Size): void;
};

export type Theater = {
  /** Gives the theater its place on the page. Returns how to close it. */
  open(host: HTMLElement): () => void;
  /** Takes the stage. `wake` asks for a new picture, `leave` gives the stage back. */
  perform(act: Act): { wake(): void; leave(): void };
  /** off: this browser can't draw in 3D, or the address says ?3d=off. */
  state(): "waiting" | "ready" | "off";
  subscribe(listener: () => void): () => void;
};

const SHARPEST = 2; // Pixels per CSS pixel. More costs a phone a lot and nobody sees it.

export function createTheater(): Theater {
  const listeners = new Set<() => void>();
  let state: ReturnType<Theater["state"]> = "waiting";
  let act: Act | null = null;
  let isLoaded = false;
  let stage: Stage | null = null;
  let clock: Clock | null = null;
  let screen: Size = { width: 1, height: 1 };

  const become = (next: typeof state) => {
    state = next;
    for (const listener of listeners) listener();
  };

  function draw(now: number, passed: number) {
    if (!stage || !act || !isLoaded) return false;
    const shot = act.direct(now, passed, screen);
    if (!shot) return false;
    const camera = stage.show(shot);
    if (camera) act.drawn(camera, shot, screen);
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
      let isOpen = true;
      const ticking = (clock = createClock(draw));
      const measure = () => {
        screen = { width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight) };
        stage?.resize(screen, Math.min(SHARPEST, window.devicePixelRatio));
        // A new size empties the picture, so it has to be drawn again before anyone sees that.
        if (draw(performance.now(), 0)) ticking.wake();
      };
      const sizes = new ResizeObserver(measure);
      const look = () => ticking.rest(document.hidden);
      document.addEventListener("visibilitychange", look);
      look();

      // First the page, then 3D.
      const start = async () => {
        const wish = new URLSearchParams(location.search).get("3d");
        if (wish === "off" || (wish !== "on" && probe() !== "fine")) return become("off");
        const { createStage } = await import("./stage");
        if (!isOpen) return;
        stage = createStage(host, () => ticking.wake());
        sizes.observe(host);
        measure();
        become("ready");
        await load();
      };
      const frame = requestAnimationFrame(() => setTimeout(() => isOpen && start()));

      return () => {
        isOpen = false;
        cancelAnimationFrame(frame);
        document.removeEventListener("visibilitychange", look);
        sizes.disconnect();
        ticking.stop();
        stage?.dispose();
        stage = null;
        isLoaded = false;
        become("waiting");
      };
    },

    perform(next) {
      act = next;
      void load();
      return {
        wake: () => {
          if (act === next) clock?.wake();
        },
        leave: () => {
          if (act !== next) return;
          act = null;
          void load();
        },
      };
    },
  };
}

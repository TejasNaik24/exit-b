import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Camera } from "../floor/types";
import type { Play, Shot } from "./stage";
import { type Act, createTheater } from "./theater";

// The theater with a pretend page and a pretend stage, so both can go wrong.

const camera = { fov: 1 } as Camera;
const play = {} as Play;
const shot = { again: false } as unknown as Shot & { again: boolean };

function pretendStage() {
  return { load: vi.fn(async () => {}), resize: vi.fn(), show: vi.fn((): Camera | null => camera), cost: vi.fn(() => work), clear: vi.fn(), dispose: vi.fn() };
}
type Chip = { onLost(): void; onRestored(): void };

let work = 5; // ms the computer needs for one picture.
let stages: (ReturnType<typeof pretendStage> & { chip: Chip })[];
let flat: ReturnType<typeof pretendStage>;
const createFlat = vi.fn(() => flat);
const createStage = vi.fn((_host: HTMLElement, chip: Chip) => {
  const stage = { ...pretendStage(), chip };
  stages.push(stage);
  return stage;
});
const file = { createStage };
const host = { getBoundingClientRect: () => ({ width: 800, height: 600 }) } as HTMLElement;

beforeEach(() => {
  work = 5;
  stages = [];
  flat = pretendStage();
  createStage.mockClear();
  createFlat.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => setTimeout(() => run(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("document", { hidden: false, addEventListener() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Opens a theater with a page that wants to show something. */
function open(loadStage: () => Promise<typeof file>, canDraw = true) {
  const theater = createTheater({ loadStage, createFlat, canDraw: () => canDraw });
  const states: string[] = [];
  theater.subscribe(() => states.push(theater.state()));
  const drawn = vi.fn();
  const act: Act = { play, direct: () => shot, drawn };
  const close = theater.open(host);
  theater.perform(act);
  return { theater, states, drawn, close };
}
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("loads 3D after the page and draws", async () => {
  const { theater, drawn } = open(async () => file);
  expect(theater.state()).toBe("waiting");
  await later(200);
  expect(theater.state()).toBe("ready");
  expect(stages[0].load).toHaveBeenCalledWith(play);
  expect(drawn).toHaveBeenCalledWith(camera, shot, { width: 800, height: 600 });
  expect(createFlat).not.toHaveBeenCalled();
});

test("draws in 2D where it can't do better, and doesn't even load 3D", async () => {
  const loadStage = vi.fn(async () => file);
  const { states, drawn } = open(loadStage, false);
  await later(200);
  expect(flat.load).toHaveBeenCalledWith(play);
  expect(drawn).toHaveBeenCalledWith(camera, shot, { width: 800, height: 600 });
  await later(20_000);
  expect(states).toEqual(["flat"]);
  expect(loadStage).not.toHaveBeenCalled();
});

describe("with more than one floor on a page", () => {
  test("the old one can be seen until the next one is there", async () => {
    const theater = createTheater({ loadStage: async () => file, createFlat, canDraw: () => true });
    theater.open(host);
    const first = theater.perform({ play, direct: () => shot, drawn: vi.fn() });
    await later(200);
    const next = { play: { ...play }, direct: () => shot, drawn: vi.fn() };
    first.leave();
    theater.perform(next);
    await later(200);
    expect(stages[0].clear).not.toHaveBeenCalled();
    expect(stages[0].load).toHaveBeenLastCalledWith(next.play);
    expect(next.drawn).toHaveBeenCalled();
  });

  test("one that the page covers isn't drawn. When it can be seen again, it's drawn once", async () => {
    const theater = createTheater({ loadStage: async () => file, createFlat, canDraw: () => true });
    theater.open(host);
    const drawn = vi.fn();
    const { wake, cover, leave } = theater.perform({ play, direct: () => shot, drawn });
    await later(200);
    drawn.mockClear();
    cover(true);
    wake();
    await later(200);
    expect(drawn).not.toHaveBeenCalled();
    cover(false);
    await later(200);
    expect(drawn).toHaveBeenCalledOnce();

    cover(true);
    leave();
    const next = vi.fn();
    theater.perform({ play, direct: () => shot, drawn: next }); // Nothing covers this one.
    await later(200);
    expect(next).toHaveBeenCalled();
  });

  test("the last one that leaves takes its picture with it", async () => {
    const theater = createTheater({ loadStage: async () => file, createFlat, canDraw: () => true });
    theater.open(host);
    const only = theater.perform({ play, direct: () => shot, drawn: vi.fn() });
    await later(200);
    only.leave();
    await later(0);
    expect(stages[0].clear).toHaveBeenCalledOnce();
  });
});

describe("when 3D doesn't start", () => {
  test("asks for the file once more", async () => {
    const loadStage = vi.fn(async () => file).mockRejectedValueOnce(new Error("Failed to load chunk"));
    const { states, drawn } = open(loadStage);
    await later(3000);
    expect(states).toEqual(["ready"]);
    expect(drawn).toHaveBeenCalled();
  });

  test("goes on in 2D after the second try, and says so", async () => {
    const loadStage = vi.fn(async () => Promise.reject(new Error("Failed to load chunk")));
    const { states, drawn } = open(loadStage);
    await later(3000);
    expect(states).toEqual(["flat"]);
    expect(loadStage).toHaveBeenCalledTimes(2);
    expect(drawn).toHaveBeenCalled();
  });

  test("the same if the browser gives it no picture", async () => {
    const refusing = { createStage: vi.fn(() => { throw new Error("Error creating WebGL context."); }) };
    const { states } = open(async () => refusing as unknown as typeof file);
    await later(3000);
    expect(states).toEqual(["flat"]);
  });

  test("goes on in 2D if the file takes too long, and doesn't change under people's hands when it comes", async () => {
    const { states, drawn } = open(() => new Promise((done) => setTimeout(done, 25_000, file)));
    await later(12_000);
    expect(states).toEqual(["flat"]);
    expect(drawn).toHaveBeenCalled();
    await later(15_000);
    expect(states).toEqual(["flat"]);
    expect(createStage).not.toHaveBeenCalled();
    expect(flat.dispose).not.toHaveBeenCalled();
  });

  test("does nothing anymore once it's closed", async () => {
    const loadStage = vi.fn(async () => Promise.reject(new Error("Failed to load chunk")));
    const { states, close } = open(loadStage);
    await later(500);
    close();
    await later(20_000);
    expect(states).toEqual([]);
    expect(loadStage).toHaveBeenCalledTimes(1);
  });
});

describe("when the graphics chip goes away", () => {
  async function lose() {
    const all = open(async () => file);
    await later(200);
    all.drawn.mockClear();
    stages[0].show.mockReturnValue(null);
    stages[0].chip.onLost();
    return all;
  }

  test("says at once that nothing is there, and draws again when it's back", async () => {
    const { drawn, states } = await lose();
    expect(drawn).toHaveBeenLastCalledWith(null, shot, expect.anything());
    await later(1000);
    stages[0].show.mockReturnValue(camera);
    stages[0].chip.onRestored();
    await later(5000);
    expect(drawn).toHaveBeenLastCalledWith(camera, shot, expect.anything());
    expect(states).toEqual(["ready"]);
    expect(stages).toHaveLength(1);
  });

  test("builds a new stage with the same floor if it stays away", async () => {
    const { drawn, theater } = await lose();
    await later(5000);
    expect(stages).toHaveLength(2);
    expect(stages[0].dispose).toHaveBeenCalled();
    expect(stages[1].load).toHaveBeenCalledWith(play);
    expect(drawn).toHaveBeenLastCalledWith(camera, shot, expect.anything());
    expect(theater.state()).toBe("ready");
  });

  test("goes on in 2D if that doesn't work either", async () => {
    const { states } = await lose();
    createStage.mockImplementationOnce(() => { throw new Error("no"); }).mockImplementationOnce(() => { throw new Error("no"); });
    await later(8000);
    expect(states).toEqual(["ready", "flat"]);
    expect(flat.load).toHaveBeenCalledWith(play);
  });
});

describe("on a slow computer", () => {
  /** Something moves all the time, and a picture comes every `gap` ms. `cost`: how long the computer really works on one. */
  async function move(gap: (picture: number) => number, { again = true, sharpness = 2, cost = gap(1), on = play } = {}) {
    let pictures = 0;
    work = cost;
    vi.stubGlobal("devicePixelRatio", sharpness);
    vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => setTimeout(() => run(performance.now()), gap(pictures++)));
    const theater = createTheater({ loadStage: async () => file, createFlat, canDraw: () => true });
    const states: string[] = [];
    theater.subscribe(() => states.push(theater.state()));
    theater.open(host);
    const { wake } = theater.perform({ play: on, direct: () => ({ ...shot, again }), drawn() {} });
    await later(300);
    return { states, wake };
  }
  const pixels = () => stages[0].resize.mock.lastCall![1];

  test("draws fewer pixels first", async () => {
    const { states } = await move(() => 50);
    expect(pixels()).toEqual({ width: 1600, height: 1200 });
    await later(10_000);
    expect(pixels()).toEqual({ width: 800, height: 600 });
    expect(states).toEqual(["ready"]);
  });

  test("goes on in 2D if that isn't enough", async () => {
    const { states } = await move(() => 90);
    await later(3500);
    expect(states).toEqual(["ready"]);
    await later(3500);
    expect(states).toEqual(["ready", "flat"]);
    expect(flat.load).toHaveBeenCalledWith(play);
    expect(stages[0].dispose).toHaveBeenCalledTimes(1);
    await later(20_000);
    expect(flat.show.mock.calls.length).toBeGreaterThan(100);
    expect([createFlat.mock.calls.length, stages.length]).toEqual([1, 1]);
  });

  test("decides within seconds, even if it gets only three pictures a second", async () => {
    const { states } = await move(() => 333);
    await later(7500);
    expect(states).toEqual(["ready", "flat"]);
  });

  test("doesn't try fewer pixels where there are no more to lose", async () => {
    const { states } = await move(() => 90, { sharpness: 1 });
    await later(3500);
    expect(states).toEqual(["ready", "flat"]);
  });

  test("stays as it is if only a few pictures take long", async () => {
    const { states } = await move((picture) => (picture % 5 === 0 ? 400 : 16));
    await later(20_000);
    expect(pixels()).toEqual({ width: 1600, height: 1200 });
    expect(states).toEqual(["ready"]);
  });

  // Chrome does this to a page that nobody can see, even while `visibilityState` still says "visible".
  describe("at night, where more happens in a picture", () => {
    const night = { isNight: true } as Play;
    const widths = () => stages[0].resize.mock.calls.map(([, pixels]) => (pixels as { width: number }).width);
    async function run(cost: () => number, gap: number) {
      const moved = await move(() => gap, { cost: 1, on: night });
      stages[0].cost.mockImplementation(cost);
      await later(20_000);
      return moved;
    }
    test("goes down step by step until it's smooth, and then stops asking", async () => {
      const { states } = await run(() => ({ 1600: 30, 1200: 20, 800: 9 })[widths().at(-1)!]!, 30);
      expect([...new Set(widths())]).toEqual([1600, 1200, 800]);
      expect(states).toEqual(["ready"]);
      expect(stages[0].cost.mock.calls.length).toBeLessThan(6);
    });
    test("keeps all pixels where the screen is slow and not the computer", async () => {
      await run(() => 6, 33);
      expect([...new Set(widths())]).toEqual([1600]);
      expect(stages[0].cost.mock.calls.length).toBe(1);
    });
  });

  test.each([1000, 333, 100])("doesn't mistake a page that the browser slows down for a slow computer, with a picture every %i ms", async (gap) => {
    const { states } = await move(() => gap, { cost: 4 });
    await later(60_000);
    expect(pixels()).toEqual({ width: 1600, height: 1200 });
    expect(states).toEqual(["ready"]);
  });

  test("still finds out that a computer is slow after the page was slowed down", async () => {
    const { states } = await move(() => 1000, { cost: 4 });
    await later(20_000);
    work = 90;
    await later(30_000);
    expect(states).toEqual(["ready", "flat"]);
  });

  test("doesn't mistake standing still for being slow", async () => {
    const { states, wake } = await move(() => 16, { again: false });
    for (let i = 0; i < 100; i++) {
      wake();
      await later(150);
    }
    expect(stages[0].show.mock.calls.length).toBeGreaterThan(90);
    expect(pixels()).toEqual({ width: 1600, height: 1200 });
    expect(states).toEqual(["ready"]);
  });
});

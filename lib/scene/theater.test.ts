import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Camera } from "../floor/types";
import type { Play, Shot } from "./stage";
import { type Act, createTheater } from "./theater";

// The theater with a pretend page and a pretend stage, so both can go wrong.

const camera = { fov: 1 } as Camera;
const play = {} as Play;
const shot = { again: false } as unknown as Shot & { again: boolean };

function pretendStage() {
  return { load: vi.fn(async () => {}), resize: vi.fn(), show: vi.fn((): Camera | null => camera), clear: vi.fn(), dispose: vi.fn() };
}
type Chip = { onLost(): void; onRestored(): void };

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

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { straighten } from "../floor/straighten";
import type { Picture } from "../floor/types";
import { drawPlan, PHOTO } from "./madeUpPlan";
import { readPaper } from "./paper";
import { readPhotoInWorker, traceLinesInWorker } from "./readInWorker";
import type { Answer, Job } from "./worker";

// With a pretend worker. worker.test.ts is about what happens inside the real one.

class PretendWorker {
  static all: PretendWorker[] = [];
  jobs: Job[] = [];
  isEnded = false;
  onmessage?: (event: { data: Answer }) => void;
  onerror?: () => void;
  constructor() {
    PretendWorker.all.push(this);
  }
  postMessage(job: Job, ...others: unknown[]) {
    expect(others).toEqual([]); // A picture that is handed over is gone for the page.
    this.jobs.push(job);
  }
  terminate() {
    this.isEnded = true;
  }
  send(...answers: Answer[]) {
    for (const data of answers) this.onmessage?.({ data });
  }
}

const { pixels, sign } = drawPlan();
const image = { ...PHOTO, close: vi.fn() } as unknown as ImageBitmap;
const light = { columns: 1, rows: 1, paper: [0.5], black: 0.1, swap: false };
const straight = { ...straighten(sign.mapCorners, PHOTO), width: 99 };
const walls = { walls: [{ a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }], halfWidth: 1.5, outline: [{ x: 0, y: 0 }] };
const noWalls = { walls: null, halfWidth: null, outline: null };

/** What the promise has become by now. */
async function settled(promise: Promise<Picture>): Promise<Picture | "waiting"> {
  await vi.advanceTimersByTimeAsync(0);
  return Promise.race([promise, Promise.resolve("waiting" as const)]);
}

beforeEach(() => {
  PretendWorker.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("Worker", PretendWorker);
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ drawImage: vi.fn(), getImageData: () => pixels }) }) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("readPhotoInWorker", () => {
  test("gives everything once the walls are there, and ends the worker", async () => {
    const picture = readPhotoInWorker(image, sign);
    const [worker] = PretendWorker.all;
    expect(worker.jobs).toEqual([{ image, size: PHOTO, sign }]);
    worker.send({ light }, { straight });
    expect(await settled(picture)).toBe("waiting");
    worker.send(walls);
    expect(await settled(picture)).toEqual({ light, straight, ...walls });
    expect(worker.isEnded).toBe(true);
    expect(image.close).not.toHaveBeenCalled();
  });

  test("goes on with what it has when the time is up", async () => {
    const picture = readPhotoInWorker(image, sign);
    PretendWorker.all[0].send({ light }, { straight });
    await vi.advanceTimersByTimeAsync(1490);
    expect(await settled(picture)).toBe("waiting");
    await vi.advanceTimersByTimeAsync(20);
    expect(await settled(picture)).toEqual({ light, straight, ...noWalls });
    expect(PretendWorker.all[0].isEnded).toBe(true);
  });

  test("always waits for the paper", async () => {
    const picture = readPhotoInWorker(image, sign, { limitMs: 200 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await settled(picture)).toBe("waiting");
    PretendWorker.all[0].send({ light });
    expect(await settled(picture)).toEqual({ light, straight: straighten(sign.mapCorners, PHOTO), ...noWalls });
  });

  test("keeps what it has when the worker fails", async () => {
    const picture = readPhotoInWorker(image, sign);
    PretendWorker.all[0].send({ light }, { straight });
    PretendWorker.all[0].onerror?.();
    expect(await settled(picture)).toEqual({ light, straight, ...noWalls });
    expect(PretendWorker.all[0].isEnded).toBe(true);
  });

  const onThePage = { light: readPaper(pixels, PHOTO, sign), straight: straighten(sign.mapCorners, PHOTO), ...noWalls };

  test.each<[string, () => void]>([
    ["when the worker fails right away", () => vi.stubGlobal("Worker", class extends PretendWorker { postMessage = () => this.onerror?.(); })],
    ["when the worker can't be made", () => vi.stubGlobal("Worker", class { constructor() { throw new Error("No."); } })],
    ["without workers", () => vi.stubGlobal("Worker", undefined)],
    ["without OffscreenCanvas", () => vi.stubGlobal("OffscreenCanvas", undefined)],
  ])("reads the paper on the page %s", async (_, breakIt) => {
    breakIt();
    const picture = readPhotoInWorker(image, sign);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await settled(picture)).toEqual(onThePage);
  });

  test("ends the worker after an abort", async () => {
    const controller = new AbortController();
    const picture = readPhotoInWorker(image, sign, { signal: controller.signal });
    controller.abort(new Error("Closed."));
    await expect(picture).rejects.toThrow("Closed.");
    expect(PretendWorker.all[0].isEnded).toBe(true);
  });

  test("doesn't even start after an abort", async () => {
    await expect(readPhotoInWorker(image, sign, { signal: AbortSignal.abort(new Error("Closed.")) })).rejects.toThrow("Closed.");
    expect(PretendWorker.all).toEqual([]);
  });

  test("counts in the pixels of the photo at 1600", async () => {
    void readPhotoInWorker({ width: 4000, height: 3000 } as ImageBitmap, sign);
    expect(PretendWorker.all[0].jobs[0].size).toEqual({ width: 1600, height: 1200 });
  });
});

describe("traceLinesInWorker", () => {
  test("gives the lines, and ends the worker", async () => {
    const lines = traceLinesInWorker(image);
    expect(PretendWorker.all[0].jobs).toEqual([{ image, size: PHOTO, sign: null }]);
    PretendWorker.all[0].send({ lines: walls.walls });
    await expect(lines).resolves.toEqual(walls.walls);
    expect(PretendWorker.all[0].isEnded).toBe(true);
  });

  test("gives none when it can't", async () => {
    vi.stubGlobal("Worker", undefined);
    await expect(traceLinesInWorker(image)).resolves.toEqual([]);
  });
});

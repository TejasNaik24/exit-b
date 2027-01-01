import { straighten } from "../floor/straighten";
import type { PaperLight, Picture, Size, Wall } from "../floor/types";
import type { Sign } from "../sign/schema";
import { readPaperInSteps } from "./paper";
import type { Job } from "./worker";

// Starts worker.ts, so that the page stays smooth while our own code looks at the photo.

const LONGEST_SIDE = 1600; // Photo pixels count at this size.
const LIMIT_MS = 1500;

// Without a worker, the page reads the paper itself, from a smaller copy and in short steps.
const LONGEST_SIDE_ON_PAGE = 800;
const STEP_MS = 8;

type Options = { signal?: AbortSignal; limitMs?: number };

/**
 * What our own code finds in the photo. After `limitMs` it goes on with what it has, and the rest is null. Only for the
 * light on the paper it always waits. Rejects after an abort.
 */
export async function readPhotoInWorker(image: ImageBitmap, sign: Sign, { signal, limitMs = LIMIT_MS }: Options = {}): Promise<Picture> {
  const photo = sizeWithin(image, LONGEST_SIDE);
  const isEnough = ({ light, walls }: Partial<Picture>, isLate: boolean) => walls !== undefined || (isLate && light !== undefined);
  const found = await ask<Picture>({ image, size: photo, sign }, isEnough, limitMs, signal);
  return {
    light: found.light ?? (await readPaperOnPage(image, photo, sign, signal)),
    straight: found.straight ?? straighten(sign.mapCorners, photo),
    walls: found.walls ?? null,
    halfWidth: found.halfWidth ?? null,
    outline: found.outline ?? null,
  };
}

/** The straight lines in a photo before there is a reading, long ones first. Only something to watch, so it can be empty. */
export async function traceLinesInWorker(image: ImageBitmap, { signal, limitMs = LIMIT_MS * 2 }: Options = {}): Promise<Wall[]> {
  const isEnough = ({ lines }: { lines?: Wall[] }, isLate: boolean) => lines !== undefined || isLate;
  const { lines } = await ask<{ lines: Wall[] }>({ image, size: sizeWithin(image, LONGEST_SIDE), sign: null }, isEnough, limitMs, signal);
  return lines ?? [];
}

/** Gives a job to a new worker and collects its answers until they are enough or it fails. The worker always ends. */
async function ask<T>(
  job: Job,
  isEnough: (found: Partial<T>, isLate: boolean) => boolean,
  limitMs: number,
  signal?: AbortSignal,
): Promise<Partial<T>> {
  signal?.throwIfAborted();
  const found: Partial<T> = {};
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return found;
  const ending = new AbortController();
  try {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    ending.signal.addEventListener("abort", () => worker.terminate());
    await new Promise<void>((resolve, reject) => {
      let isLate = false;
      const check = () => isEnough(found, isLate) && resolve();
      const timer = setTimeout(() => {
        isLate = true;
        check();
      }, limitMs);
      ending.signal.addEventListener("abort", () => clearTimeout(timer));
      signal?.addEventListener("abort", () => reject(signal.reason), { signal: ending.signal });
      worker.onmessage = ({ data }: MessageEvent<Partial<T>>) => {
        Object.assign(found, data);
        check();
      };
      worker.onerror = () => resolve();
      worker.postMessage(job); // Without handing the image over, so the page can go on using it.
    });
  } catch {
    signal?.throwIfAborted(); // Anything else is a worker that couldn't start. The page goes on without it.
  } finally {
    ending.abort();
  }
  return found;
}

/** The light on the paper, in steps too short to notice. */
async function readPaperOnPage(image: ImageBitmap, photo: Size, sign: Sign, signal?: AbortSignal): Promise<PaperLight> {
  const { width, height } = sizeWithin(image, LONGEST_SIDE_ON_PAGE);
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, width, height);
  const steps = readPaperInSteps(context.getImageData(0, 0, width, height), photo, sign);
  for (let start = performance.now(); ; ) {
    const { done, value } = steps.next();
    if (done) return value;
    if (performance.now() - start < STEP_MS) continue;
    await new Promise((resolve) => setTimeout(resolve));
    signal?.throwIfAborted();
    start = performance.now();
  }
}

/** The size of a picture with at most this many pixels on its longer side. */
function sizeWithin({ width, height }: Size, longest: number): Size {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

import type { Size, Wall } from "../floor/types";
import type { Sign } from "../sign/schema";
import { traceLines } from "./lines";
import { readInParts, type Part } from "./read";

// Runs beside the page, started by readInWorker.ts. It sends each part as soon as it has it.

/** Without a sign there is no reading yet, and it only looks for lines. `size` is the one of the photo at 1600. */
export type Job = { image: ImageBitmap; size: Size; sign: Sign | null };
export type Answer = Part | { lines: Wall[] };

self.onmessage = ({ data: { image, size, sign } }: MessageEvent<Job>) => {
  const answer = (part: Answer) => self.postMessage(part);
  const context = new OffscreenCanvas(size.width, size.height).getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, size.width, size.height);
  image.close(); // This is a copy. The page keeps its own.
  const pixels = context.getImageData(0, 0, size.width, size.height);
  if (sign) for (const part of readInParts(pixels, size, sign)) answer(part);
  else answer({ lines: traceLines(pixels) });
};

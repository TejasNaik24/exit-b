import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { traceLines } from "./lines";
import { drawPlan, PHOTO } from "./madeUpPlan";
import { readPhoto } from "./read";
import type { Answer, Job } from "./worker";

const { pixels, sign } = drawPlan();
const image = { ...PHOTO, close: vi.fn() } as unknown as ImageBitmap;
const sent: Answer[] = [];
const scope: { postMessage(answer: Answer): void; onmessage?(event: { data: Job }): void } = {
  postMessage: (answer) => sent.push(structuredClone(answer)),
};

beforeAll(async () => {
  vi.stubGlobal("self", scope);
  vi.stubGlobal("OffscreenCanvas", class {
    getContext = () => ({ drawImage: vi.fn(), getImageData: () => pixels });
  });
  await import("./worker");
});
beforeEach(() => void sent.splice(0));
afterAll(() => vi.unstubAllGlobals());

test("sends the paper first, then the straighter map, then the walls", () => {
  scope.onmessage?.({ data: { image, size: PHOTO, sign } });
  expect(sent.map((answer) => Object.keys(answer))).toEqual([["light"], ["straight"], ["walls", "halfWidth", "outline"]]);
  expect(Object.assign({}, ...sent)).toEqual(readPhoto(pixels, PHOTO, sign));
  expect(image.close).toHaveBeenCalled(); // Its own copy.
});

test("sends the lines when there is no reading yet", () => {
  scope.onmessage?.({ data: { image, size: PHOTO, sign: null } });
  expect(sent).toEqual([{ lines: traceLines(pixels) }]);
});

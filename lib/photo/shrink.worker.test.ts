import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Shrunk, ShrinkJob } from "./shrink.worker";

const file = new Blob(["photo"]);
const job: ShrinkJob = { file, send: { width: 4000, height: 3000 }, show: { width: 1600, height: 1200 } };
const sent: (Shrunk | null)[] = [];
const scope: { postMessage(answer: Shrunk | null): void; onmessage?(event: { data: ShrinkJob }): Promise<void> } = { postMessage: (answer) => sent.push(answer) };

/** Every JPEG that was made: its size in pixels and its quality. */
const made: { width: number; height: number; quality: number }[] = [];
const painted: string[] = [];
/** How big a JPEG gets, in bytes for each pixel at full quality. */
let weight: number;
const decode = vi.fn();

beforeAll(async () => {
  vi.stubGlobal("self", scope);
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal("OffscreenCanvas", class {
    constructor(readonly width: number, readonly height: number) {}
    getContext = () => ({
      set fillStyle(color: string) { painted.push(color); },
      fillRect: () => painted.push("fill"),
      drawImage: (_: unknown, x: number, y: number, width: number, height: number) => painted.push(`picture ${x} ${y} ${width} ${height}`),
    });
    async convertToBlob({ type, quality }: { type: string; quality: number }) {
      expect(type).toBe("image/jpeg");
      made.push({ width: this.width, height: this.height, quality });
      return { size: this.width * this.height * quality * weight } as Blob;
    }
  });
  await import("./shrink.worker");
});
beforeEach(() => {
  for (const list of [sent, made, painted]) list.splice(0);
  weight = 0.1;
  decode.mockReset().mockResolvedValue({ close: vi.fn() });
});
afterAll(() => vi.unstubAllGlobals());

test("turns the photo upright and makes both pictures", async () => {
  await scope.onmessage!({ data: job });
  expect(decode).toHaveBeenCalledWith(file, { imageOrientation: "from-image", resizeWidth: 4000, resizeHeight: 3000, resizeQuality: "high" });
  expect(made).toEqual([{ width: 4000, height: 3000, quality: 0.9 }, { width: 1600, height: 1200, quality: 0.9 }]);
  expect(sent).toEqual([{ send: { size: 1_080_000 }, show: { size: 172_800 } }]);
});

test("a see-through picture gets white paper and not black", async () => {
  await scope.onmessage!({ data: job });
  expect(painted.slice(0, 3)).toEqual(["#fff", "fill", "picture 0 0 4000 3000"]);
});

test("a heavy photo loses quality first and then size, until the server takes it", async () => {
  weight = 0.6;
  await scope.onmessage!({ data: job });
  const forGemini = made.slice(0, -1);
  expect(forGemini.slice(0, 4)).toEqual([0.9, 0.8, 0.7].map((quality) => ({ width: 4000, height: 3000, quality })).concat({ width: 3200, height: 2400, quality: 0.7 }));
  expect(sent[0]!.send.size).toBeLessThanOrEqual(4_300_000);
  expect(made.at(-1)).toEqual({ width: 1600, height: 1200, quality: 0.9 });
});

test("says so when it can't be opened", async () => {
  decode.mockRejectedValue(new Error("no picture"));
  await scope.onmessage!({ data: job });
  expect(sent).toEqual([null]);
});

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Size } from "../floor/types";
import { PhotoError, photoIn, sizesFor, takePhoto } from "./take";
import type { Shrunk, ShrinkJob } from "./shrink.worker";

// With a pretend worker and a pretend <img>. shrink.worker.test.ts is about what happens inside the real worker.

const FILE = new File(["a photo"], "map.jpg", { type: "image/jpeg" });
const SHRUNK: Shrunk = { send: new Blob(["big"]), show: new Blob(["small"]) };

class PretendWorker {
  static all: PretendWorker[] = [];
  jobs: ShrinkJob[] = [];
  isEnded = false;
  onmessage?: (event: { data: Shrunk | null }) => void;
  onerror?: () => void;
  constructor() {
    PretendWorker.all.push(this);
  }
  postMessage(job: ShrinkJob) {
    this.jobs.push(job);
  }
  terminate() {
    this.isEnded = true;
  }
}

let natural: Size | null;
const addresses = new Set<string>();

beforeEach(() => {
  PretendWorker.all = [];
  natural = { width: 4032, height: 3024 };
  addresses.clear();
  vi.stubGlobal("Worker", PretendWorker);
  vi.stubGlobal("Image", class {
    onload?: () => void;
    onerror?: () => void;
    naturalWidth = natural?.width ?? 0;
    naturalHeight = natural?.height ?? 0;
    set src(_: string) {
      queueMicrotask(() => (natural ? this.onload?.() : this.onerror?.()));
    }
  });
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    addresses.add("blob:1");
    return "blob:1";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((address) => void addresses.delete(address));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const problemOf = (promise: Promise<unknown>) => promise.then(() => "none", (error) => (error instanceof PhotoError ? error.code : error));
const worker = () => vi.waitUntil(() => PretendWorker.all[0]?.jobs.length && PretendWorker.all[0]);

describe("sizesFor", () => {
  test("a phone photo gets smaller, once for Gemini and once for the page", () => {
    expect(sizesFor({ width: 8064, height: 6048 })).toEqual({ send: { width: 4096, height: 3072 }, show: { width: 1600, height: 1200 } });
    expect(sizesFor({ width: 3024, height: 4032 })).toEqual({ send: { width: 3024, height: 4032 }, show: { width: 1200, height: 1600 } });
  });

  test("a small one is never enlarged", () => {
    expect(sizesFor({ width: 800, height: 416 })).toEqual({ send: { width: 800, height: 416 }, show: { width: 800, height: 416 } });
  });

  test("a very long one keeps at least one pixel", () => {
    expect(sizesFor({ width: 20_000, height: 3 }).show).toEqual({ width: 1600, height: 1 });
  });
});

describe("takePhoto", () => {
  test("gives both pictures and the size of the one on the page", async () => {
    const taken = takePhoto(FILE);
    (await worker()).onmessage!({ data: SHRUNK });
    expect(await taken).toEqual({ ...SHRUNK, size: { width: 1600, height: 1200 } });
    expect(PretendWorker.all[0].jobs).toEqual([{ file: FILE, send: { width: 4032, height: 3024 }, show: { width: 1600, height: 1200 } }]);
    expect(PretendWorker.all[0].isEnded).toBe(true);
    expect(addresses.size).toBe(0);
  });

  test("says when it's too small to read", async () => {
    natural = { width: 599, height: 400 };
    expect(await problemOf(takePhoto(FILE))).toBe("too_small");
    expect(PretendWorker.all).toEqual([]);
  });

  test("the smallest photo that was ever read is fine", async () => {
    natural = { width: 800, height: 566 };
    const taken = takePhoto(FILE);
    (await worker()).onmessage!({ data: SHRUNK });
    expect((await taken).size).toEqual({ width: 800, height: 566 });
  });

  test("tells an iPhone photo this browser can't open from something that isn't a photo", async () => {
    natural = null;
    const box = (brand: string) => new File([new Uint8Array([0, 0, 0, 24]), `ftyp${brand}`, "more"], "IMG_1.HEIC");
    for (const brand of ["heic", "heix", "hevc", "hevx", "mif1", "msf1"]) expect(await problemOf(takePhoto(box(brand)))).toBe("heic");
    expect(await problemOf(takePhoto(box("isom")))).toBe("cant_open"); // a video
    expect(await problemOf(takePhoto(new File(["%PDF-1.7"], "map.pdf", { type: "application/pdf" })))).toBe("cant_open");
    expect(await problemOf(takePhoto(new File([], "empty.jpg")))).toBe("cant_open");
    expect(addresses.size).toBe(0);
  });

  test("says so when the worker can't draw it, or breaks", async () => {
    const first = problemOf(takePhoto(FILE));
    (await worker()).onmessage!({ data: null });
    expect(await first).toBe("cant_open");
    PretendWorker.all = [];
    const second = problemOf(takePhoto(FILE));
    (await worker()).onerror!();
    expect(await second).toBe("cant_open");
    expect(PretendWorker.all[0].isEnded).toBe(true);
  });

  test("an abort ends it at once", async () => {
    const stop = new AbortController();
    const taken = problemOf(takePhoto(FILE, stop.signal));
    await worker();
    stop.abort("stopped");
    expect(await taken).toBe("stopped");
    expect(PretendWorker.all[0].isEnded).toBe(true);
    expect(await problemOf(takePhoto(FILE, stop.signal))).toBe("stopped");
    expect(PretendWorker.all.length).toBe(1);
  });
});

describe("photoIn", () => {
  const dropped = (files: File[], types: string[] = files.length ? ["Files"] : []) => ({ files, types }) as unknown as DataTransfer;
  const codeOf = (data: DataTransfer) => {
    try {
      return photoIn(data);
    } catch (error) {
      return (error as PhotoError).code;
    }
  };

  test("takes the first picture", () => {
    const note = new File(["a"], "note.txt", { type: "text/plain" });
    expect(codeOf(dropped([note, FILE]))).toBe(FILE);
  });

  test("takes an iPhone photo that comes without a type", () => {
    const heic = new File(["a"], "IMG_0001.HEIC");
    expect(codeOf(dropped([heic]))).toBe(heic);
  });

  test("says when it's another kind of file", () => {
    expect(codeOf(dropped([new File(["a"], "map.pdf", { type: "application/pdf" })]))).toBe("cant_open");
  });

  test("says when a picture from another page comes only as an address", () => {
    expect(codeOf(dropped([], ["text/uri-list", "text/html"]))).toBe("only_a_link");
  });

  test("doesn't care about text", () => {
    expect(codeOf(dropped([], ["text/plain"]))).toBe(null);
    expect(codeOf(dropped([], ["text/plain", "text/html"]))).toBe(null);
  });
});

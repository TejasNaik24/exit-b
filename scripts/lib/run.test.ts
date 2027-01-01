import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { MissingKeyError } from "../../lib/gemini";
import { ModelUnavailableError } from "../../lib/sign/readSign";
import { parseSign } from "../../lib/sign/schema";
import { SIZE, testReading } from "../../lib/sign/testFloor";
import { cacheKey, runSigns, type RunOptions } from "./run";
import { parseSetup } from "./setup";

let root: string;
let options: RunOptions;
let calls: string[];
let waits: number[];

const answer = async (raw: unknown = testReading()) => ({
  sign: parseSign(raw), raw, ms: 1500, calls: 1, tokens: { input: 3000, output: 2000, thinking: 500 },
});
const deps = (read: (model: string) => ReturnType<typeof answer> = () => answer()) => ({
  read: async (_photo: unknown, model: string) => {
    calls.push(model);
    return read(model);
  },
  sleep: async (ms: number) => void waits.push(ms),
  log: () => {},
});

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "exit-b-run-"));
  options = {
    photosDir: join(root, "test-signs"),
    resultsDir: join(root, "results"),
    setups: ["model-a", "model-b"].map(parseSetup),
    delayMs: 5000,
    resolution: "high",
  };
  calls = [];
  waits = [];
  mkdirSync(options.photosDir);
  for (const [name, background] of [["one.jpg", "white"], ["two.jpg", "grey"]]) {
    await sharp({ create: { ...SIZE, channels: 3, background } }).jpeg().toFile(join(options.photosDir, name));
  }
});
afterEach(() => {
  rmSync(root, { recursive: true });
});

describe("runSigns", () => {
  test("reads every photo with every model and saves the results", async () => {
    const results = await runSigns(options, deps());
    expect(results.map((r) => [r.photo, r.model, r.ok])).toEqual([
      ["one.jpg", "model-a", true],
      ["one.jpg", "model-b", true],
      ["two.jpg", "model-a", true],
      ["two.jpg", "model-b", true],
    ]);
    const saved = JSON.parse(readFileSync(join(options.resultsDir, "one.jpg/model-a.high.json"), "utf8"));
    expect(saved.reading).toEqual(testReading());
    expect(existsSync(join(options.resultsDir, "one.jpg/model-a.high.overlay.jpg"))).toBe(true);
    expect(existsSync(join(options.resultsDir, "index.html"))).toBe(true);
  });

  // The sign's own route goes to A, though C is closer.
  test("finds the route the app will give, and its backup", async () => {
    const [first] = await runSigns(options, deps());
    expect(first).toMatchObject({
      green: { source: "printed", destination: { id: "A" } },
      backup: { source: "computed", destination: { id: "C" } },
    });
  });

  test("saves the token counts, and works out the cost again from them on a rerun", async () => {
    const setups = ["gemini-3.5-flash-lite@high", "model-a"].map(parseSetup);
    const only = { ...options, only: "one.jpg", setups };
    await runSigns(only, deps());
    const file = join(options.resultsDir, "one.jpg/gemini-3.5-flash-lite@high.high.json");
    const tokens = { input: 3000, output: 2000, thinking: 500 };
    expect(JSON.parse(readFileSync(file, "utf8")).tokens).toEqual(tokens);
    const [lite, unpriced] = await runSigns(only, deps());
    expect(lite).toMatchObject({ cached: true, tokens, cost: expect.closeTo(0.00715, 8) });
    expect(unpriced).toMatchObject({ cached: true, tokens, cost: null });
  });

  test("keeps one model at two thinking levels apart", async () => {
    const levels: unknown[] = [];
    const read = async (_photo: unknown, model: string, { thinking }: { thinking?: string } = {}) => {
      levels.push([model, thinking]);
      return answer();
    };
    const only = { ...options, only: "one.jpg", setups: ["model-a@low", "model-a@high", "model-a"].map(parseSetup) };
    const results = await runSigns(only, { ...deps(), read });
    expect(levels).toEqual([["model-a", "low"], ["model-a", "high"], ["model-a", undefined]]);
    expect(results.map((r) => r.model)).toEqual(["model-a@low", "model-a@high", "model-a"]);
    for (const name of ["model-a@low", "model-a@high", "model-a"]) {
      expect(existsSync(join(options.resultsDir, `one.jpg/${name}.high.json`))).toBe(true);
    }
    const page = readFileSync(join(options.resultsDir, "index.html"), "utf8");
    expect(page).toContain("<h3>model-a@low</h3>");
    expect(page).toContain('src="one.jpg/model-a%40low.high.overlay.jpg"');
    expect((await runSigns(only, { ...deps(), read })).every((r) => r.ok && r.cached)).toBe(true);
  });

  // The limit belongs to the model, so asking again at another level would only waste time.
  test("skips every thinking level of a model that hit its limit", async () => {
    const setups = ["model-a@low", "model-a@high", "model-b"].map(parseSetup);
    await runSigns({ ...options, only: "one.jpg", setups }, deps(async (model) => {
      if (model === "model-a") throw new ModelUnavailableError("daily limit");
      return answer();
    }));
    expect(calls).toEqual(["model-a", "model-b"]);
  });

  test("puts the right answers on the page, and never gives them to Gemini", async () => {
    const sent: unknown[] = [];
    const read = async (...args: unknown[]) => {
      sent.push(args);
      return answer();
    };
    const sign = { file: "one.jpg", url: "", author: "", license: "", answer: "Left to Stair 2.", backup: null };
    await runSigns({ ...options, testSet: [sign] }, { ...deps(), read });
    expect(readFileSync(join(options.resultsDir, "index.html"), "utf8")).toContain("Left to Stair 2.");
    expect(sent[0]).toEqual([{ data: expect.any(Buffer), mimeType: "image/jpeg" }, "model-a", { resolution: "high" }]);
  });

  test("waits between calls, but not before the first", async () => {
    await runSigns(options, deps());
    expect(waits).toEqual([5000, 5000, 5000]);
  });

  test("a rerun makes no calls and doesn't wait", async () => {
    await runSigns(options, deps());
    calls = [];
    waits = [];
    const results = await runSigns(options, deps());
    expect(calls).toEqual([]);
    expect(waits).toEqual([]);
    expect(results.every((r) => r.ok && r.cached && r.seconds === 1.5)).toBe(true);
  });

  test("checks saved readings again, so later fixes to our code reach them for free", async () => {
    const badDoor = { ...testReading(), doors: [{ label: "201" }] };
    await runSigns(options, deps(() => answer(badDoor)));
    const [first] = await runSigns(options, deps());
    expect(first).toMatchObject({ ok: true, cached: true, sign: { warnings: [expect.stringContaining("201")] } });
  });

  test("skips a model that hit its limit and finishes the others", async () => {
    const results = await runSigns(options, deps(async (model) => {
      if (model === "model-a") throw new ModelUnavailableError("daily limit");
      return answer();
    }));
    expect(calls).toEqual(["model-a", "model-b", "model-b"]);
    expect(results.map((r) => r.ok)).toEqual([false, true, false, true]);
  });

  test("still uses saved readings for a model that hit its limit", async () => {
    await runSigns({ ...options, only: "two.jpg" }, deps());
    const results = await runSigns(options, deps(async () => {
      throw new ModelUnavailableError("daily limit");
    }));
    expect(results.map((r) => r.ok)).toEqual([false, false, true, true]);
  });

  test("a failed reading becomes a row, isn't saved, and is tried again next time", async () => {
    const only = { ...options, only: "one.jpg", setups: [parseSetup("model-a")] };
    const failed = await runSigns(only, deps(async () => { throw new Error("boom"); }));
    expect(failed).toEqual([{ ok: false, photo: "one.jpg", model: "model-a", error: "boom" }]);
    expect((await runSigns(only, deps()))[0]).toMatchObject({ ok: true, cached: false });
  });

  test("a photo that can't be opened becomes a row", async () => {
    writeFileSync(join(options.photosDir, "broken.jpg"), "not a photo");
    const results = await runSigns(options, deps());
    expect(results.filter((r) => r.photo === "broken.jpg").map((r) => r.ok)).toEqual([false, false]);
    expect(results.filter((r) => r.ok)).toHaveLength(4);
  });

  test("handles a photo with no map in it", async () => {
    const nothing = testReading({ isEvacuationMap: false, youAreHere: null, mapCorners: null, nodes: [], edges: [], doors: [], printedRoutes: [] });
    const results = await runSigns(options, deps(() => answer(nothing)));
    expect(results.every((r) => r.ok && r.green === null)).toBe(true);
  });

  test("stops when the key is missing", async () => {
    await expect(runSigns(options, deps(async () => { throw new MissingKeyError(); }))).rejects.toThrow(MissingKeyError);
  });

  test("--only with an unknown photo lists the ones there are", async () => {
    await expect(runSigns({ ...options, only: "three.jpg" }, deps())).rejects.toThrow(/one\.jpg, two\.jpg/);
  });

  test("explains where photos go when there are none", async () => {
    rmSync(options.photosDir, { recursive: true });
    await expect(runSigns(options, deps())).rejects.toThrow(/test-signs/);
  });
});

test("the cache key changes with the photo, model, thinking level, resolution and prompt", () => {
  const base = { photo: Buffer.from("a"), model: "m", resolution: "high" as const, fingerprint: "f" };
  const keys = [
    base,
    { ...base, photo: Buffer.from("b") },
    { ...base, model: "n" },
    { ...base, thinking: "low" as const },
    { ...base, thinking: "high" as const },
    { ...base, resolution: "ultra_high" as const },
    { ...base, fingerprint: "g" },
  ].map(cacheKey);
  expect(new Set(keys).size).toBe(7);
  expect(cacheKey({ ...base })).toBe(keys[0]);
});

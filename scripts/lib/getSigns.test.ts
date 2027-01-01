import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { getSigns, USER_AGENT } from "./getSigns";

let root: string;
let dir: string;
let image: Buffer;
let requests: { url: string; userAgent: string | null }[];
let waits: number[];

const SIGNS = ["one.jpg", "two.jpg", "three.jpg"].map((file) => ({ file, url: `https://example.test/${file}` }));
const deps = (answer: (url: string) => Response = () => new Response(new Uint8Array(image))) => ({
  fetch: async (url: string, init?: RequestInit) => {
    requests.push({ url, userAgent: new Headers(init?.headers).get("user-agent") });
    return answer(url);
  },
  sleep: async (ms: number) => void waits.push(ms),
  log: () => {},
});

beforeAll(async () => {
  const noise = { type: "gaussian" as const, mean: 128, sigma: 40 };
  image = await sharp({ create: { width: 200, height: 200, channels: 3, background: "white", noise } }).jpeg().toBuffer();
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "exit-b-get-"));
  dir = join(root, "test-signs");
  requests = [];
  waits = [];
});
afterEach(() => rmSync(root, { recursive: true }));

test("saves every photo, says who is asking, and waits a second between downloads", async () => {
  expect(await getSigns(SIGNS, dir, deps())).toEqual([]);
  expect(requests).toEqual(SIGNS.map(({ url }) => ({ url, userAgent: USER_AGENT })));
  expect(waits).toEqual([1000, 1000]);
  expect(readFileSync(join(dir, "two.jpg")).equals(image)).toBe(true);
});

test("skips photos that are already there, without waiting for them", async () => {
  await getSigns(SIGNS.slice(0, 2), dir, deps());
  requests = [];
  waits = [];
  expect(await getSigns(SIGNS, dir, deps())).toEqual([]);
  expect(requests.map(({ url }) => url)).toEqual([SIGNS[2].url]);
  expect(waits).toEqual([]);
});

test("lists what failed and carries on, leaving no broken file to be skipped next time", async () => {
  const failed = await getSigns(SIGNS, dir, deps((url) => {
    if (url.endsWith("one.jpg")) return new Response("blocked", { status: 403 });
    if (url.endsWith("two.jpg")) return new Response(new Uint8Array(image.subarray(0, image.length / 2)));
    return new Response(new Uint8Array(image));
  }));
  expect(failed.map(({ file }) => file)).toEqual(["one.jpg", "two.jpg"]);
  expect(failed[0].error).toContain("403");
  expect(readdirSync(dir)).toEqual(["three.jpg"]);
});

test("lists a photo that was already there but doesn't open, and leaves it alone", async () => {
  await getSigns(SIGNS, dir, deps());
  writeFileSync(join(dir, "one.jpg"), "not a photo");
  expect((await getSigns(SIGNS, dir, deps())).map(({ file }) => file)).toEqual(["one.jpg"]);
  expect(existsSync(join(dir, "one.jpg"))).toBe(true);
});

test("gives the reason behind a network failure, not just \"fetch failed\"", async () => {
  const failed = await getSigns(SIGNS.slice(0, 1), dir, deps(() => {
    throw new TypeError("fetch failed", { cause: new Error("connect ECONNRESET") });
  }));
  expect(failed[0].error).toBe("fetch failed (connect ECONNRESET)");
});

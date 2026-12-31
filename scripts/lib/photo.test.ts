import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { isPhoto, preparePhoto } from "./photo";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "exit-b-photo-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true });
});

// Stored lying down (red left, blue right) with a tag saying "turn me upright", like an iPhone does.
// Shown correctly it is 200 x 400 with red on top.
async function sidewaysJpeg(name: string) {
  const half = { width: 200, height: 200, channels: 3 as const };
  const file = join(dir, name);
  await sharp({ create: { width: 400, height: 200, channels: 3, background: "blue" } })
    .composite([{ input: { create: { ...half, background: "red" } }, left: 0, top: 0 }])
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toFile(file);
  return file;
}

async function expectUpright(file: string) {
  const out = join(dir, "out.jpg");
  const photo = await preparePhoto(file, out);
  expect([photo.width, photo.height]).toEqual([200, 400]);
  const saved = sharp(out);
  const { format, orientation } = await saved.metadata();
  expect(format).toBe("jpeg");
  expect(orientation ?? 1).toBe(1);
  const { data, info } = await saved.raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels)].slice(0, 3);
  const [topRed, , topBlue] = at(100, 50);
  const [bottomRed, , bottomBlue] = at(100, 350);
  expect(topRed).toBeGreaterThan(200);
  expect(topBlue).toBeLessThan(60);
  expect(bottomBlue).toBeGreaterThan(200);
  expect(bottomRed).toBeLessThan(60);
}

describe("preparePhoto", () => {
  test("turns a sideways JPEG upright", async () => {
    await expectUpright(await sidewaysJpeg("sideways.jpg"));
  });

  test.runIf(process.platform === "darwin")("turns a sideways HEIC upright", async () => {
    const heic = join(dir, "IMG_1.HEIC");
    execFileSync("sips", ["-s", "format", "heic", await sidewaysJpeg("for-heic.jpg"), "--out", heic]);
    await expectUpright(heic);
  });

  test("shrinks a huge photo to 4096 px on its longest side", async () => {
    const file = join(dir, "huge.png");
    await sharp({ create: { width: 8192, height: 200, channels: 3, background: "red" } }).png().toFile(file);
    const photo = await preparePhoto(file, join(dir, "huge.jpg"));
    expect([photo.width, photo.height]).toEqual([4096, 100]);
  });

  test("returns the exact bytes it saved", async () => {
    const out = join(dir, "same.jpg");
    const photo = await preparePhoto(await sidewaysJpeg("same-in.jpg"), out);
    expect(photo.data.equals(readFileSync(out))).toBe(true);
  });
});

test("isPhoto picks out photos and skips everything else", () => {
  const names = ["a.HEIC", "b.jpg", "c.jpeg", "d.png", "e.webp", ".DS_Store", "notes.txt", "._a.jpg"];
  expect(names.filter(isPhoto)).toEqual(["a.HEIC", "b.jpg", "c.jpeg", "d.png", "e.webp"]);
});

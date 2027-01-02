import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import type { Picture } from "./floor/types";
import { readPhoto } from "./photo/read";
import { sample } from "./photo/testing";
import { SAMPLES, type SampleId } from "./samples";
import { findBackup } from "./sign/backup";
import { reading } from "./sign/fixtures/readings";
import { findRoute, type Route } from "./sign/route";
import type { Sign } from "./sign/schema";

const folder = (id: SampleId) => `public/samples/${id}`;
const sizeOf = (id: SampleId) => SAMPLES.find((sample) => sample.id === id)!.photo;
const signOf = (id: SampleId): Sign => JSON.parse(readFileSync(`${folder(id)}/reading.json`, "utf8"));

function waysOut(id: SampleId, noStairs = false) {
  const [sign, size] = [signOf(id), sizeOf(id)];
  const a = findRoute(sign, size, { noStairs });
  return { a, b: a && findBackup(sign, size, a, { noStairs }) };
}
const turns = (route: Route | null) => route?.steps.map(({ turn }) => turn);
const exitOf = (id: SampleId, route: Route | null) => signOf(id).nodes.find((node) => node.id === route?.destination.id)!;

describe("the samples", () => {
  test("hotel: left to the stairs, or right, right, right to the other stairs", () => {
    const { a, b } = waysOut("hotel");
    expect(turns(a)).toEqual(["left", "arrive"]);
    expect(a?.steps[0].doors).toEqual({ left: 6, right: 8 });
    expect(turns(b)).toEqual(["right", "right", "right", "arrive"]);
    expect([a, b].map((route) => exitOf("hotel", route).needsStairs)).toEqual([true, true]);
    expect(waysOut("hotel", true).a).toBeNull();
  });

  test("apartments: Stair 2, or around to Stair 1", () => {
    const { a, b } = waysOut("apartments");
    expect(turns(a)).toEqual(["left", "right", "arrive"]);
    expect(a?.destination.label).toBe("STAIR 2");
    expect(turns(b)).toEqual(["right", "around", "arrive"]);
    expect(b?.destination.label).toBe("STAIR 1");
    // Without the second sentence, people would walk back through the same hallway, to where it's blocked.
    expect(b?.text).toBe("Go right. Turn around. Take the hallway next to this one. You're at the exit, STAIR 1. Take the stairs.");
    expect(waysOut("apartments", true).a).toBeNull();
  });

  test("office: both ways are step-free, so no stairs changes nothing", () => {
    const { a, b } = waysOut("office");
    expect(turns(a)).toEqual(["right", "right", "arrive"]);
    expect(turns(b)).toEqual(["left", "left", "arrive"]);
    expect([a, b].map((route) => exitOf("office", route).needsStairs)).toEqual([false, false]);
    expect(waysOut("office", true)).toEqual(waysOut("office"));
  });

  // Two photos begin in the middle of a title, and the bottom of the office has a company's logo. That's cut off, and every point moves with it.
  test.each([
    ["hotel", "second/01", { width: 1600, height: 853 }],
    ["apartments", "second/02", { width: 1024, height: 678 }],
    ["office", "second/12", { width: 800, height: 416 }],
  ] as const)("the cropped %s gives the same directions as the whole one", (id, name, size) => {
    const whole = reading(name);
    const a = findRoute(whole.sign, whole.size)!;
    expect(waysOut(id).a?.text).toBe(a.text);
    expect(waysOut(id).b?.text).toBe(findBackup(whole.sign, whole.size, a)?.text);
    expect(sizeOf(id)).toMatchObject(size);
    for (const { point: [y] } of [...signOf(id).nodes, ...signOf(id).doors]) expect(y >= 0 && y <= 1000).toBe(true);
  });

  test.each(SAMPLES)("$name: the pictures are upright, small enough and have no camera data", async ({ id, photo, thumb }) => {
    for (const [file, size] of [["photo.jpg", photo], ["thumb.jpg", thumb]] as const) {
      const path = `${folder(id)}/${file}`;
      expect(size.src).toBe(`/samples/${id}/${file}`);
      expect(existsSync(path)).toBe(true);
      const { width, height, orientation, exif } = await sharp(path).metadata();
      expect({ width, height }).toEqual({ width: size.width, height: size.height });
      expect({ orientation, exif }).toEqual({ orientation: undefined, exif: undefined });
    }
    expect(Math.max(photo.width, photo.height)).toBeLessThanOrEqual(1600);
  });

  // If this fails, run `npm run samples`.
  test.each(SAMPLES)("$name: has the printed walls that our code finds in its photo", async ({ id }) => {
    const saved: Picture = JSON.parse(readFileSync(`${folder(id)}/picture.json`, "utf8"));
    const { pixels, photo, sign } = await sample(id);
    const fresh = readPhoto(pixels, photo, sign);
    expect(saved.walls).toHaveLength(fresh.walls!.length);
    saved.walls!.forEach(({ a, b }, i) => {
      const wall = fresh.walls![i];
      expect(Math.max(Math.abs(a.x - wall.a.x), Math.abs(a.y - wall.a.y), Math.abs(b.x - wall.b.x), Math.abs(b.y - wall.b.y))).toBeLessThan(0.02);
    });
    expect(saved.outline).toHaveLength(fresh.outline!.length);
    expect(saved.straight).toEqual(JSON.parse(JSON.stringify(fresh.straight)));
    expect(saved.light.paper).toHaveLength(saved.light.columns * saved.light.rows);
  });

  test("are credited with links, and CREDITS.md says what was changed", () => {
    const credits = readFileSync("CREDITS.md", "utf8");
    for (const { credit, id } of SAMPLES) {
      expect(credits).toContain(credit.source);
      expect(credits).toContain(credit.license.url);
      expect(credits).toContain(`public/samples/${id}`);
      expect(credit.changes.length).toBeGreaterThan(10);
    }
  });
});

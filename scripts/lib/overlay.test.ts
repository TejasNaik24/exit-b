import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { findBackup } from "../../lib/sign/backup";
import { findRoute, type Route } from "../../lib/sign/route";
import type { Sign } from "../../lib/sign/schema";
import { SIZE, testSign } from "../../lib/sign/testFloor";
import { COLORS, drawOverlay } from "./overlay";

async function pixelsOf(sign: Sign, routes: { green: Route; backup: Route | null }) {
  const dir = mkdtempSync(join(tmpdir(), "exit-b-overlay-"));
  try {
    const photo = join(dir, "photo.jpg");
    const out = join(dir, "overlay.png");
    await sharp({ create: { ...SIZE, channels: 3, background: "white" } }).jpeg().toFile(photo);
    await drawOverlay(photo, SIZE, sign, routes, out);
    const { data, info } = await sharp(out).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([SIZE.width, SIZE.height]);
    return (x: number, y: number) =>
      `#${data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3).toString("hex")}`;
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("draws each layer in its colour, where the reading says it is", async () => {
  const oddId = { id: "<&>", point: [950, 50] as [number, number], kind: "corner" as const, label: null, needsStairs: null };
  const sign = testSign({ nodes: [...testSign().nodes, oddId] });
  const green = findRoute(sign, SIZE, { ignorePrinted: true })!;
  const hex = await pixelsOf(sign, { green, backup: findBackup(sign, SIZE, green) });

  expect(hex(800, 650)).toBe(COLORS.hallway); // J1 to F, on neither route
  expect(hex(500, 500)).toBe(COLORS.printed); // J1 to A
  expect(hex(800, 300)).toBe(COLORS.computed); // J1 to C
  expect(hex(1250, 500)).toBe(COLORS.backup); // you-are-here to J2, on the way to B
  expect(hex(900, 470)).toBe(COLORS.door);
  expect(hex(1100, 520)).toBe(COLORS.youAreHere);
  expect(hex(1000, 50)).toBe(COLORS.corners); // top edge of the map outline
});

test("draws the way out of a room, for the route and for the backup", async () => {
  const sign = testSign({ youAreHere: [750, 550] });
  const green = findRoute(sign, SIZE)!;
  const backup = findBackup(sign, SIZE, green);
  expect((await pixelsOf(sign, { green, backup }))(1100, 600)).toBe(COLORS.computed);
  expect((await pixelsOf(sign, { green, backup }))(1105, 600)).toBe(COLORS.backup); // Wider, so it shows beside it.
});

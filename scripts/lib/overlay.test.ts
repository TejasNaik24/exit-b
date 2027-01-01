import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { findBackup } from "../../lib/sign/backup";
import { findRoute } from "../../lib/sign/route";
import { SIZE, testSign } from "../../lib/sign/testFloor";
import { COLORS, drawOverlay } from "./overlay";

test("draws each layer in its colour, where the reading says it is", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exit-b-overlay-"));
  try {
    const photo = join(dir, "photo.jpg");
    const out = join(dir, "overlay.png");
    await sharp({ create: { ...SIZE, channels: 3, background: "white" } }).jpeg().toFile(photo);
    const oddId = { id: "<&>", point: [950, 50] as [number, number], kind: "corner" as const, label: null, needsStairs: null };
    const sign = testSign({ nodes: [...testSign().nodes, oddId] });
    const green = findRoute(sign, SIZE, { ignorePrinted: true })!;
    await drawOverlay(photo, SIZE, sign, { green, backup: findBackup(sign, SIZE, green) }, out);

    const { data, info } = await sharp(out).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([SIZE.width, SIZE.height]);
    const hex = (x: number, y: number) =>
      `#${data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3).toString("hex")}`;

    expect(hex(800, 650)).toBe(COLORS.hallway); // J1 to F, on neither route
    expect(hex(500, 500)).toBe(COLORS.printed); // J1 to A
    expect(hex(800, 300)).toBe(COLORS.computed); // J1 to C
    expect(hex(1250, 500)).toBe(COLORS.backup); // you-are-here to J2, on the way to B
    expect(hex(900, 470)).toBe(COLORS.door);
    expect(hex(1100, 520)).toBe(COLORS.youAreHere);
    expect(hex(1000, 50)).toBe(COLORS.corners); // top edge of the map outline
  } finally {
    rmSync(dir, { recursive: true });
  }
});

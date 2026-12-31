import { execFile } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import sharp from "sharp";

const run = promisify(execFile);
const LONGEST_SIDE = 4096;

export type Photo = { data: Buffer; width: number; height: number };

export const isPhoto = (name: string) => !name.startsWith(".") && /\.(heic|heif|jpe?g|png|webp)$/i.test(name);

/**
 * Saves an upright JPEG copy. Gemini and the overlay both use this exact file, so the points
 * Gemini returns line up with the picture they are drawn on.
 */
export async function preparePhoto(source: string, destination: string): Promise<Photo> {
  const isHeic = /\.hei[cf]$/i.test(source);
  const converted = `${destination}.from-heic.jpg`;
  try {
    // sharp can't open iPhone HEIC files. macOS can.
    if (isHeic) {
      await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "95", source, "--out", converted]);
    }
    const { data, info } = await sharp(isHeic ? converted : source)
      .autoOrient()
      .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer({ resolveWithObject: true });
    await writeFile(destination, data);
    return { data, width: info.width, height: info.height };
  } finally {
    await rm(converted, { force: true });
  }
}

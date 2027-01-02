import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { Picture, XY } from "../lib/floor/types";
import { readPhoto } from "../lib/photo/read";
import { SAMPLES, type SampleId } from "../lib/samples";
import { crop, rowsOf } from "../lib/sign/fixtures/crop";
import { reading } from "../lib/sign/fixtures/readings";
import { parseSign, type Sign, type SignReading } from "../lib/sign/schema";
import { fail } from "./lib/env";

// Builds public/samples from the photos in test-signs/ and the saved readings. Run `npm run get-signs` first.

const LONGEST_SIDE = 1600;

const SOURCES: Record<SampleId, { photo: string; reading: string }> = {
  hotel: { photo: "01-japan-hotel.jpg", reading: "second/01" },
  apartments: { photo: "02-us-apartments.jpg", reading: "second/02" },
  office: { photo: "12-swedish-office.png", reading: "second/12" },
};

async function build(id: SampleId) {
  const source = SOURCES[id];
  const path = join("test-signs", source.photo);
  if (!existsSync(path)) throw new Error(`${path} is missing. Run npm run get-signs first.`);
  const { autoOrient } = await sharp(path).metadata();
  const { from, to } = rowsOf(id, autoOrient.height);

  // Upright, without camera data, and never enlarged.
  const whole = await sharp(path).autoOrient().toBuffer();
  const photo = await sharp(whole)
    .extract({ left: 0, top: from, width: autoOrient.width, height: to - from })
    .toBuffer()
    .then((data) => sharp(data).resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside", withoutEnlargement: true }))
    .then((image) => image.flatten({ background: "white" }).jpeg({ quality: 84, mozjpeg: true }))
    .then((image) => image.toBuffer({ resolveWithObject: true }));

  const sign = parseSign(crop(reading(source.reading).reading, id, autoOrient.height));
  const thumb = await sharp(photo.data)
    .extract(aroundMap(sign, photo.info))
    .resize({ width: 480, height: 320 })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();

  const folder = join("public", "samples", id);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "photo.jpg"), photo.data);
  await writeFile(join(folder, "thumb.jpg"), thumb);
  await writeFile(join(folder, "reading.json"), `${JSON.stringify(sign)}\n`);
  const picture = await pictureOf(photo.data, sign);
  await writeFile(join(folder, "picture.json"), `${JSON.stringify(picture)}\n`);
  const kb = (data: Buffer) => `${Math.round(data.length / 1024)} KB`;
  const walls = picture.walls ? `${picture.walls.length} printed walls` : "no printed walls";
  console.log(`${id}: ${photo.info.width}x${photo.info.height}, photo ${kb(photo.data)}, thumbnail ${kb(thumb)}, ${walls}`);
}

/** What our own code sees in the photo. A browser takes half a second for this, so the samples have it saved. */
async function pictureOf(photo: Buffer, sign: Sign): Promise<Picture> {
  const { data, info } = await sharp(photo).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const size = { width: info.width, height: info.height };
  const { light, straight, walls, outline, halfWidth } = readPhoto({ ...size, data: new Uint8ClampedArray(data) }, size, sign);
  const round = (value: number, digits = 2) => Number(value.toFixed(digits));
  const at = ({ x, y }: XY) => ({ x: round(x), y: round(y) });
  return {
    straight,
    light: { ...light, paper: light.paper.map((value) => round(value, 3)), black: round(light.black, 3) },
    walls: walls && walls.map(({ a, b }) => ({ a: at(a), b: at(b) })),
    halfWidth: halfWidth && round(halfWidth),
    outline: outline && outline.map(at),
  };
}

/** The biggest 3:2 part of the photo with the map in its middle. */
function aroundMap(sign: SignReading, { width, height }: { width: number; height: number }) {
  const corners = Object.values(sign.mapCorners ?? {});
  const middle = (axis: 0 | 1, side: number) => {
    const values = corners.map((corner) => (corner[axis] / 1000) * side);
    return values.length ? (Math.min(...values) + Math.max(...values)) / 2 : side / 2;
  };
  const size = { width: Math.round(Math.min(width, height * 1.5)), height: Math.round(Math.min(height, width / 1.5)) };
  const start = (centre: number, part: number, side: number) => Math.round(Math.min(Math.max(centre - part / 2, 0), side - part));
  return { left: start(middle(1, width), size.width, width), top: start(middle(0, height), size.height, height), ...size };
}

async function main() {
  for (const { id } of SAMPLES) await build(id);
}

main().catch(fail);

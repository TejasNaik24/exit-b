import type { Size } from "../floor/types";

// Runs beside the page, started by take.ts. Turns a photo upright and makes it smaller, twice.

export type ShrinkJob = { file: Blob; send: Size; show: Size };
/** Two JPEGs without camera data. */
export type Shrunk = { send: Blob; show: Blob };

/** In bytes. Our server takes 4.4 MB, and Vercel refuses more than 4.5. */
const LARGEST = 4_300_000;
const QUALITY = 0.9;

self.onmessage = async ({ data: { file, send, show } }: MessageEvent<ShrinkJob>) => {
  try {
    const picture = await createImageBitmap(file, {
      imageOrientation: "from-image", resizeWidth: send.width, resizeHeight: send.height, resizeQuality: "high",
    });
    const shrunk: Shrunk = { send: await lightEnough(picture, send), show: await draw(picture, show, QUALITY) };
    picture.close();
    self.postMessage(shrunk);
  } catch {
    self.postMessage(null);
  }
};

/** Gives up quality first, because Gemini needs the small print. */
async function lightEnough(picture: ImageBitmap, size: Size): Promise<Blob> {
  for (let { width, height } = size, quality = QUALITY; ; ) {
    const blob = await draw(picture, { width, height }, quality);
    if (blob.size <= LARGEST) return blob;
    if (quality > 0.71) quality = Math.round((quality - 0.1) * 10) / 10;
    else [width, height] = [Math.round(width * 0.8), Math.round(height * 0.8)];
  }
}

function draw(picture: ImageBitmap, { width, height }: Size, quality: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false })!;
  context.fillStyle = "#fff"; // Or the see-through parts of a PNG would turn black.
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, width, height);
  return canvas.convertToBlob({ type: "image/jpeg", quality });
}

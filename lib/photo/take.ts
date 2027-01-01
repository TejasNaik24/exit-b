import type { Size } from "../floor/types";
import type { Shrunk, ShrinkJob } from "./shrink.worker";

// From the visitor's hand to two upright JPEGs. The photo never leaves the browser here.

export type PhotoProblem =
  /** An iPhone photo in a browser that can't open those. Only Safari can. */
  | "heic"
  | "cant_open"
  | "too_small"
  /** A picture dragged over from another page often comes only as its address. */
  | "only_a_link";

export class PhotoError extends Error {
  constructor(readonly code: PhotoProblem) {
    super(code);
  }
}

/** `send` goes to Gemini. `show` is for everything on the page, and its size is the one that points and lines count in. */
export type TakenPhoto = Shrunk & { size: Size };

const FOR_GEMINI = 4096; // The longest side, as in all our tests.
const FOR_PAGE = 1600;
/** The smallest photo that was ever read had 800 pixels. Below this it's a thumbnail. */
const SMALLEST = 600;
const IPHONE_BRANDS = ["heic", "heix", "hevc", "hevx", "mif1", "msf1"];

/** Rejects with a PhotoError, or with the reason of an abort. */
export async function takePhoto(file: Blob, signal?: AbortSignal): Promise<TakenPhoto> {
  signal?.throwIfAborted();
  const natural = await sizeOf(file);
  signal?.throwIfAborted();
  if (!natural) throw new PhotoError((await isFromIPhone(file)) ? "heic" : "cant_open");
  if (Math.max(natural.width, natural.height) < SMALLEST) throw new PhotoError("too_small");
  const sizes = sizesFor(natural);
  return { ...(await shrink({ file, ...sizes }, signal)), size: sizes.show };
}

export function sizesFor(natural: Size): { send: Size; show: Size } {
  const within = (longest: number): Size => {
    const scale = Math.min(1, longest / Math.max(natural.width, natural.height));
    return { width: Math.max(1, Math.round(natural.width * scale)), height: Math.max(1, Math.round(natural.height * scale)) };
  };
  return { send: within(FOR_GEMINI), show: within(FOR_PAGE) };
}

/** The photo in something dropped or pasted. null if it has nothing to do with pictures, such as text. Throws a PhotoError. */
export function photoIn({ files, types }: Pick<DataTransfer, "files" | "types">): File | null {
  const all = [...files];
  const photo = all.find(({ type, name }) => type.startsWith("image/") || (type === "" && /\.hei[cf]$/i.test(name)));
  if (photo) return photo;
  if (all.length > 0) throw new PhotoError("cant_open");
  if (types.includes("text/uri-list")) throw new PhotoError("only_a_link");
  return null;
}

/** The upright size. null if this browser can't open it. */
function sizeOf(file: Blob): Promise<Size | null> {
  const address = URL.createObjectURL(file);
  return new Promise<Size | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve(null);
    image.src = address;
  }).finally(() => URL.revokeObjectURL(address));
}

/** Its first bytes say so. The name and the type can be missing or wrong. */
async function isFromIPhone(file: Blob): Promise<boolean> {
  const start = new TextDecoder("latin1").decode(await file.slice(4, 12).arrayBuffer());
  return start.startsWith("ftyp") && IPHONE_BRANDS.includes(start.slice(4));
}

/** In a worker, because opening a big photo would freeze the page in Safari. */
async function shrink(job: ShrinkJob, signal?: AbortSignal): Promise<Shrunk> {
  const ending = new AbortController();
  try {
    const worker = new Worker(new URL("./shrink.worker.ts", import.meta.url), { type: "module" });
    ending.signal.addEventListener("abort", () => worker.terminate());
    return await new Promise<Shrunk>((resolve, reject) => {
      const giveUp = () => reject(new PhotoError("cant_open"));
      signal?.addEventListener("abort", () => reject(signal.reason), { signal: ending.signal });
      worker.onmessage = ({ data }: MessageEvent<Shrunk | null>) => (data ? resolve(data) : giveUp());
      worker.onerror = giveUp;
      worker.postMessage(job);
    });
  } finally {
    ending.abort();
  }
}

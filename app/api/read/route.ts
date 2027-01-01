import { after } from "next/server";
import { lastEvent, type ReadErrorCode, type ReadEvent } from "../../../lib/reading/events";
import { nextReset } from "../../../lib/reading/limit";
import { liveRead, ReadError } from "../../../lib/reading/live";
import { canRead } from "../../../lib/reading/region";

/** In seconds. Vercel cuts us off then, so our own limit comes before it. */
export const maxDuration = 300;
const LIMIT_MS = 285_000;
const PING_MS = 10_000;
/** In bytes. Vercel itself refuses more than 4.5 MB. */
const LARGEST_PHOTO = 4_400_000;
/** In bytes. An upload of unknown size that gets here may never end. */
const ENDLESS = 20_000_000;
/** Some browsers hold back an answer until about this many bytes are there. */
const FIRST_LINE = 1024;

const HEADERS = {
  "Content-Type": "application/x-ndjson",
  "Cache-Control": "no-store, no-transform",
  "X-Content-Type-Options": "nosniff",
};

/** Says whether live reading is allowed here, so nobody sends a photo for nothing. */
export function GET(request: Request) {
  return Response.json({ live: canRead(request.headers) }, { headers: { "Cache-Control": "no-store" } });
}

/** Takes a JPEG and answers with one event per line while Gemini reads it. The photo is never saved. */
export async function POST(request: Request) {
  const began = performance.now();
  const passed = () => performance.now() - began;
  const log = (end: string, detail?: string) =>
    console.log(`read: ${end} after ${(passed() / 1000).toFixed(1)} s${detail ? `, ${detail}` : ""}`);
  const refuse = (code: ReadErrorCode, status: number) => {
    log(code);
    return new Response(`${JSON.stringify({ type: "error", code } satisfies ReadEvent)}\n`, { status, headers: HEADERS });
  };

  // First of all: where live reading isn't allowed, the photo isn't touched.
  if (!canRead(request.headers)) return refuse("region", 403);

  let photo: Awaited<ReturnType<typeof readPhoto>>;
  try {
    photo = await readPhoto(request);
  } catch {
    log("cancelled", "Gemini wasn't asked");
    return new Response(null, { status: 499 }); // Nobody is there to hear it.
  }
  if (photo === "bad_photo") return refuse(photo, 400);
  if (photo === "photo_too_big") return refuse(photo, 413);

  const stop = new AbortController();
  const cancel = () => stop.abort(new ReadError("cancelled"));
  if (request.signal.aborted) cancel();
  request.signal.addEventListener("abort", cancel, { once: true });

  let out: ReadableStreamDefaultController<Uint8Array> | undefined;
  const encoder = new TextEncoder();
  const send = (event: ReadEvent, length = 0) => out?.enqueue(encoder.encode(`${JSON.stringify(event).padEnd(length)}\n`));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      out = controller;
    },
    cancel() {
      out = undefined; // Writing to it now would throw.
      cancel();
    },
  });

  async function read(jpeg: Buffer) {
    const limit = setTimeout(() => stop.abort(new ReadError("too_slow")), LIMIT_MS - passed());
    const ping = setInterval(() => send({ type: "ping" }), PING_MS);
    try {
      send({ type: "start" }, FIRST_LINE);
      const last = lastEvent(await liveRead(jpeg, send, stop.signal));
      send(last);
      log(last.type === "error" ? last.code : last.type);
    } catch (error) {
      const { code, detail } = error instanceof ReadError ? error : new ReadError("server", "a bug of ours");
      if (code !== "cancelled") send({ type: "error", code, ...(code === "daily_limit" && { resetsAt: nextReset() }) });
      log(code, detail);
    } finally {
      clearTimeout(limit);
      clearInterval(ping);
      out?.close();
      out = undefined;
    }
  }

  // After a cancel, Vercel may stop us at once. This asks it to wait until the line is logged.
  after(read(photo));
  return new Response(body, { headers: HEADERS });
}

/** The photo, or what is wrong with it. Throws if the upload breaks off. */
async function readPhoto(request: Request): Promise<Buffer | "bad_photo" | "photo_too_big"> {
  // A page of another site can't send this type without asking us first. So it can't use up our readings.
  if (!/^image\/jpeg\b/i.test(request.headers.get("content-type") ?? "")) return "bad_photo";
  if (Number(request.headers.get("content-length")) > LARGEST_PHOTO) return "photo_too_big";

  // From here on we take all of it, even if it's no good. Chrome listens only once it has sent everything, and a rest
  // that nobody took would block the next request on the same connection.
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader!.read()) {
    size += chunk.value.length;
    if (size <= LARGEST_PHOTO) chunks.push(chunk.value);
    else if (size > ENDLESS) break;
  }
  if (size > LARGEST_PHOTO) return "photo_too_big";
  const photo = Buffer.concat(chunks);
  return photo[0] === 0xff && photo[1] === 0xd8 ? photo : "bad_photo";
}

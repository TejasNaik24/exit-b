import type { ReadErrorCode, ReadEvent } from "./events";

const ADDRESS = "/api/read";
/** The server says something every 10 seconds. This long without a line means it's gone. */
const SILENCE_MS = 35_000;
/** Bytes per ms of a slow phone. While it's still sending the photo, no line can come. */
const SLOW_UPLOAD = 50;

/** False where live reading isn't allowed, so nobody sends a photo for nothing. If it isn't clear, the POST will tell. */
export async function canReadLive(signal?: AbortSignal): Promise<boolean> {
  const stop = new AbortController();
  try {
    const ask = fetch(ADDRESS, { cache: "no-store", signal: stop.signal });
    const answer = await within(ask.then((each) => (each.ok ? each.json() : null)), 5000, signal);
    return answer?.live !== false;
  } catch {
    return true;
  } finally {
    stop.abort();
  }
}

/**
 * Sends a photo and gives every event of its reading. It always ends with exactly one "done" or "error" and never
 * throws. Only after an abort it just ends, at once.
 */
export async function* requestReading(photo: Blob, signal: AbortSignal): AsyncGenerator<ReadEvent> {
  if (signal.aborted) return;
  const stop = new AbortController();
  let problem: ReadErrorCode = "no_connection";
  let patience = SILENCE_MS + photo.size / SLOW_UPLOAD;
  try {
    const answer = await within(
      fetch(ADDRESS, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: photo,
        signal: stop.signal,
      }),
      patience,
      signal,
    );
    problem = problemOf(answer.status);
    patience = SILENCE_MS;

    const reader = answer.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (let done = false; !done; ) {
      const began = performance.now();
      const chunk = await within(reader.read(), patience, signal);
      const waited = performance.now() - began;
      // Longer than it had patience means the page was asleep. The rest of the line is on its way then.
      patience = waited > patience ? SILENCE_MS : patience - waited;
      done = chunk.done;
      text += decoder.decode(chunk.value, { stream: !done });
      const lines = text.split("\n");
      text = done ? "" : lines.pop()!;
      for (const line of lines) {
        patience = SILENCE_MS;
        const event = parse(line);
        if (!event || event.type === "ping") continue;
        yield event;
        if (signal.aborted || event.type === "done" || event.type === "error") return;
      }
    }
  } catch {
    // No connection, or silence. `problem` says which error that is.
  } finally {
    stop.abort();
  }
  if (!signal.aborted) yield { type: "error", code: problem };
}

/** What an answer means that isn't ours, such as a page from Vercel. */
function problemOf(status: number): ReadErrorCode {
  if (status === 413) return "photo_too_big";
  if (status === 504) return "too_slow";
  if (status === 429) return "busy";
  return status >= 400 ? "server" : "no_connection";
}

const TYPES = new Set<string>([
  "start",
  "thinking",
  "value",
  "item",
  "restart",
  "ping",
  "done",
  "error",
] satisfies ReadEvent["type"][]);

function parse(line: string): ReadEvent | null {
  try {
    const event = JSON.parse(line) as ReadEvent | null;
    return event && TYPES.has(event.type) ? event : null;
  } catch {
    return null;
  }
}

/** Waits for a promise, but not longer than `ms` and not past an abort. */
async function within<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let giveUp = () => {};
  const over = new Promise<never>((_, reject) => {
    giveUp = () => reject(new Error("Gave up waiting"));
  });
  const listen = () => {
    const due = performance.now() + Math.max(ms, 0);
    timer = setTimeout(() => {
      // Much too late means the page was asleep. What came in the meantime gets to be heard first.
      if (performance.now() - due > 2000) listen();
      else giveUp();
    }, ms);
  };
  listen();
  signal?.addEventListener("abort", giveUp);
  if (signal?.aborted) giveUp();
  try {
    return await Promise.race([promise, over]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", giveUp);
  }
}

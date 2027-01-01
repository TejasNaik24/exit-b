import type { GoogleGenAI } from "@google/genai";
import { getGemini, MissingKeyError } from "../gemini";
import { isDailyLimit, readSign, SignReadError, type CreateFn } from "../sign/readSign";
import { signSchema, type Sign } from "../sign/schema";
import { SIGN_LISTS, thinkingEvent, type Piece, type ReadErrorCode, type ReadEvent } from "./events";
import { createHeadingReader, wordsIn } from "./google";
import { createPieceReader } from "./pieces";
import { strip } from "./record";
import type { Recorded } from "./rhythm";

/** The model for live readings and how long it thinks. This is the one place to change it. */
export const READER = { model: "gemini-helium", thinking: "low" } as const;

/** Later than this, a second answer might not be finished before the site has to stop. */
const SECOND_TRY_BEFORE_MS = 150_000;

/**
 * Why a reading ended early. The message is always ours, because Google's error still has the photo in it.
 * No status and no cause, on purpose: readSign would wait and ask again, or throw the cause instead.
 */
export class ReadError extends Error {
  constructor(
    readonly code: ReadErrorCode | "cancelled",
    readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ReadError";
  }
}

type Options = {
  gemini?: (signal: AbortSignal) => GoogleGenAI;
  /** False: one request at most, even if its answer is unusable. */
  secondTry?: boolean;
  /** Hears every event from Google, without IDs and signatures. */
  record?: (event: Recorded) => void;
};

/** Reads one photo and sends each part the moment it's there. Throws only ReadError. An abort stops the request. */
export async function liveRead(
  photo: Buffer,
  send: (event: ReadEvent) => void,
  signal: AbortSignal,
  options: Options = {},
): Promise<Sign> {
  const { model, thinking } = READER;
  const create = streamingCreate(send, signal, options);
  try {
    return (await readSign({ data: photo, mimeType: "image/jpeg" }, model, { thinking, create })).sign;
  } catch (error) {
    throw error instanceof SignReadError ? new ReadError("unusable") : error;
  }
}

function streamingCreate(
  send: (event: ReadEvent) => void,
  signal: AbortSignal,
  { gemini = getGemini, secondTry = true, record }: Options,
): CreateFn {
  const began = performance.now();
  let tries = 0;
  return async (request) => {
    let asked = false;
    try {
      signal.throwIfAborted();
      if (++tries > 1) {
        if (!secondTry || performance.now() - began >= SECOND_TRY_BEFORE_MS) throw new ReadError("unusable");
        send({ type: "restart" });
      }

      let text = "";
      let end: Pick<Awaited<ReturnType<CreateFn>>, "status" | "usage"> | undefined;
      const think = createHeadingReader((heading) => send(thinkingEvent(heading)));
      const read = createPieceReader(SIGN_LISTS, (piece) => {
        if (looksRight(piece)) send(piece);
      });

      const sent = performance.now();
      const answer = gemini(signal).interactions.create(
        {
          ...request,
          stream: true,
          automatic_continuation: false,
          generation_config: { ...request.generation_config, thinking_summaries: "auto" },
        },
        // No timeout_ms: together with a signal, the SDK ignores it.
        { retries: { strategy: "none" }, signal },
      );
      asked = true;
      for await (const event of untilStopped(answer, signal)) {
        record?.({ at: Math.round(performance.now() - sent), event: strip(event) });
        const words = wordsIn(event);
        if (words?.from === "thought") think(words.text);
        if (words?.from === "answer") {
          text += words.text;
          read(words.text);
        }
        if (event?.event_type === "error") {
          const { code = "", message } = event.error ?? {};
          // Treated below like a request that Google refused.
          throw { status: STATUS[code] ?? 400, error: { code, message } };
        }
        if (event?.event_type === "interaction.completed") {
          end = { status: event.interaction.status, usage: event.interaction.usage };
          break; // Nothing else comes, so don't wait for Google to close the connection.
        }
      }
      // The SDK doesn't mind if a stream just stops.
      if (!end) throw new ReadError("no_connection", "the answer stopped before its end");
      // Words or a code block around the JSON aren't worth a second request.
      return { ...end, output_text: text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1) || text };
    } catch (error) {
      throw toReadError(error, signal, asked);
    }
  };
}

/** The events of an answer. It's over at the stop signal, even if the connection doesn't notice it. */
async function* untilStopped<T>(answer: PromiseLike<AsyncIterable<T>>, signal: AbortSignal): AsyncGenerator<T> {
  let stop = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop);
  });
  let events: AsyncIterator<T> | undefined;
  try {
    events = (await Promise.race([answer, stopped]))[Symbol.asyncIterator]();
    for (;;) {
      const next = await Promise.race([events.next(), stopped]);
      if (next.done) return;
      signal.throwIfAborted();
      yield next.value;
    }
  } finally {
    signal.removeEventListener("abort", stop);
    // Closes the connection. Nobody waits for that, because after a stop it may never answer.
    events?.return?.().catch(() => {});
  }
}

/** A light check before anything is drawn. The full one comes at the end. */
function looksRight(piece: Piece): boolean {
  const { shape } = signSchema;
  if (piece.type === "item") return shape[piece.list as (typeof SIGN_LISTS)[number]].element.safeParse(piece.value).success;
  return Object.hasOwn(shape, piece.key) && shape[piece.key as keyof typeof shape].safeParse(piece.value).success;
}

/** Inside a stream, Google sends only a code. These are the statuses its docs give them. */
const STATUS: Record<string, number> = {
  too_many_requests: 429,
  rate_limit_exceeded: 429,
  quota_exceeded: 429,
  api_error: 500,
  service_unavailable: 503,
  deadline_exceeded: 504,
  gateway_timeout: 504,
};

function toReadError(thrown: unknown, signal: AbortSignal, asked: boolean): ReadError {
  if (signal.aborted) {
    const reason: unknown = signal.reason;
    let code: ReadError["code"] = "cancelled";
    if (reason instanceof ReadError) code = reason.code;
    else if ((reason as Error | undefined)?.name === "TimeoutError") code = "too_slow";
    return new ReadError(code, asked ? "Gemini request stopped" : "Gemini wasn't asked");
  }
  if (thrown instanceof ReadError) return thrown;
  if (thrown instanceof MissingKeyError) return new ReadError("server", "no Gemini key");

  const error = thrown as Parameters<typeof isDailyLimit>[0];
  const { status } = error;
  if (status === undefined) return new ReadError("no_connection", "lost the connection to Gemini");
  const name = error.error?.error?.code ?? error.error?.code;
  // This goes into the log. So only a word that looks like a code, and never text that could have the photo in it.
  const detail = `Gemini said ${status}${typeof name === "string" && /^[a-z_]{1,40}$/.test(name) ? ` ${name}` : ""}`;
  if (isDailyLimit(error)) return new ReadError("daily_limit", detail);
  if (status === 504) return new ReadError("too_slow", detail);
  if (status === 429 || status >= 500) return new ReadError("busy", detail);
  return new ReadError("server", detail);
}

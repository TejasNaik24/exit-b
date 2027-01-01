import { GoogleGenAI } from "@google/genai";

// A pretend network under the real @google/genai package. Each request gets the next answer. Only for tests.

export type Answer = (signal: AbortSignal) => Response | Promise<Response>;

export type Asked = {
  url: string;
  headers: Headers;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  /** True once our side stopped the request. */
  stopped: boolean;
};

export function pretendGemini(...answers: Answer[]) {
  const asked: Asked[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const signal = input instanceof Request ? input.signal : request.signal;
    const each: Asked = { url: request.url, headers: request.headers, body: await request.json(), stopped: false };
    asked.push(each);
    signal.addEventListener("abort", () => (each.stopped = true));
    signal.throwIfAborted(); // as the real fetch does
    const answer = answers.shift();
    if (!answer) throw new Error("The pretend Gemini ran out of answers");
    return answer(signal);
  };
  return { asked, fetch, gemini: () => new GoogleGenAI({ apiKey: "test", httpOptions: { fetch } }) };
}

/** Google's events as they come over the wire. `bytes` cuts them anywhere, also inside a letter. */
export function stream(
  events: { event: unknown }[],
  options: {
    /** "cut": it just stops. "drop": the connection breaks. "silent": nothing more ever comes. */
    end?: "done" | "cut" | "drop" | "silent";
    bytes?: number;
  } = {},
): Answer {
  const { end = "done", bytes = Infinity } = options;
  const lines = events.map(({ event }) => `event: ${(event as { event_type: string }).event_type}\ndata: ${JSON.stringify(event)}\n\n`);
  if (end === "done") lines.push("event: done\ndata: [DONE]\n\n");
  const all = new TextEncoder().encode(lines.join(""));
  return (signal) => {
    let at = 0;
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => signal.addEventListener("abort", () => controller.error(signal.reason)),
      async pull(controller) {
        await null;
        if (signal.aborted) return;
        if (at < all.length) {
          controller.enqueue(all.slice(at, at + bytes));
          at += bytes;
        } else if (end === "drop") controller.error(new TypeError("terminated"));
        else if (end !== "silent") controller.close();
        else await new Promise(() => {});
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
}

/** Google's answer when it refuses a request. */
export const refuse =
  (status: number, code: string, message = "The image /9j/4AAQ is in this message."): Answer =>
  () =>
    Response.json({ error: { code, message } }, { status });

export const offline: Answer = () => Promise.reject(new TypeError("fetch failed"));

/** Waits before it answers, unless the request is stopped first. */
export const after =
  (ms: number, answer: Answer): Answer =>
  (signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(answer(signal)), ms);
      signal.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)));
    });

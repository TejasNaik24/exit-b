import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { reading } from "../sign/fixtures/readings";
import type { ReadEvent } from "./events";
import { replay } from "./replay";
import { canReadLive, requestReading } from "./request";

const sign = { ...reading("second/01").sign, floorLabel: "避難経路図 2階 🚪", unsure: ["非常口"] };
const photo = new Blob([new Uint8Array(1000)], { type: "image/jpeg" });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const line = (event: unknown) => `${JSON.stringify(event)}\n`;
const encode = (text: string) => new TextEncoder().encode(text);

/** A server that sends these chunks. A number is a wait in ms. Without an end, it stays silent. */
function server(chunks: (string | Uint8Array | number)[], { status = 200, end = true, answerAfter = 0 } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const signal = init.signal!;
    const stopped = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    stopped.catch(() => {});
    const wait = (ms: number) => Promise.race([new Promise((resolve) => setTimeout(resolve, ms)), stopped]);
    if (answerAfter) await wait(answerAfter);
    const left = [...chunks];
    return new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => signal.addEventListener("abort", () => controller.error(signal.reason)),
        async pull(controller) {
          const next = left.shift();
          if (typeof next === "number") return wait(next).then(() => this.pull!(controller), () => {});
          if (next !== undefined) return controller.enqueue(typeof next === "string" ? encode(next) : next);
          if (end) return controller.close();
          await stopped.catch(() => {});
        },
      }),
      { status },
    );
  });
  return calls;
}

/** Everything that comes out, and after how many seconds it was over. */
async function listen(signal = new AbortController().signal, onEvent?: (event: ReadEvent) => void) {
  const events: ReadEvent[] = [];
  const began = performance.now();
  let seconds = NaN;
  const done = (async () => {
    for await (const event of requestReading(photo, signal)) {
      events.push(event);
      onEvent?.(event);
    }
    seconds = (performance.now() - began) / 1000;
  })();
  await vi.runAllTimersAsync();
  await done;
  return { events, seconds };
}

describe("requestReading", () => {
  test("sends the photo as it is, and gives every event", async () => {
    const sent: ReadEvent[] = [];
    for await (const event of replay(sign, 0)) sent.push(event);
    const calls = server(sent.map(line));
    expect((await listen()).events).toEqual(sent);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: "/api/read", init: { method: "POST", body: photo } });
    expect(new Headers(calls[0].init.headers).get("content-type")).toBe("image/jpeg");
  });

  test.each([1, 2, 3, 7, 1000])("lines can be cut every %i bytes, also inside a letter", async (size) => {
    const sent = [{ type: "start" }, { type: "value", key: "floorLabel", value: sign.floorLabel }, { type: "done", sign }];
    const all = encode(sent.map(line).join(""));
    const cuts = Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));
    server(cuts);
    expect((await listen()).events).toEqual(sent);
  });

  test("the last line counts without a line break, and the first one with spaces behind it", async () => {
    server([`${JSON.stringify({ type: "start" })}${" ".repeat(1000)}\n`, JSON.stringify({ type: "done", sign })]);
    expect((await listen()).events).toEqual([{ type: "start" }, { type: "done", sign }]);
  });

  test("keeps pings to itself", async () => {
    server([line({ type: "start" }), 10_000, line({ type: "ping" }), 10_000, line({ type: "ping" }), line({ type: "done", sign })]);
    expect((await listen()).events.map(({ type }) => type)).toEqual(["start", "done"]);
  });

  test("nothing comes after the last event", async () => {
    const calls = server([line({ type: "done", sign }), line({ type: "error", code: "busy" }), line({ type: "start" })], { end: false });
    expect((await listen()).events).toEqual([{ type: "done", sign }]);
    expect(calls[0].init.signal!.aborted).toBe(true); // The connection doesn't stay open.
  });

  test("passes on the server's own error, with its time", async () => {
    const error = { type: "error", code: "daily_limit", resetsAt: "2027-01-01T08:00:00.000Z" };
    server([line({ type: "start" }), line(error)]);
    expect((await listen()).events).toEqual([{ type: "start" }, error]);
  });

  test("passes on the reason even if the status is an error too", async () => {
    server([line({ type: "error", code: "region" })], { status: 403 });
    expect((await listen()).events).toEqual([{ type: "error", code: "region" }]);
  });

  test.each([
    [413, "Request Entity Too Large\n\nFUNCTION_PAYLOAD_TOO_LARGE\n", "photo_too_big"],
    [504, "An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT\n", "too_slow"],
    [504, '{"error":{"code":"504","message":"An error occurred"}}', "too_slow"],
    [429, "Too many requests", "busy"],
    [500, "<!DOCTYPE html>\n<html><body>500</body></html>", "server"],
    [502, "", "server"],
    [503, '{"type":"something else"}', "server"],
    [403, "Forbidden", "server"],
    [404, "null\n12\n[]", "server"],
    [200, "", "no_connection"],
    [200, line({ type: "start" }), "no_connection"],
    [200, `${line({ type: "start" })}{"type":"do`, "no_connection"],
  ])("a %i that isn't ours (%j) is %s", async (status, body, code) => {
    server([body], { status });
    const { events } = await listen();
    expect(events.at(-1)).toEqual({ type: "error", code });
    expect(events.filter(({ type }) => type === "error" || type === "done")).toHaveLength(1);
  });

  test("a stream that was cut off after the time limit page counts by its status only if nothing better came", async () => {
    server([line({ type: "start" }), "FUNCTION_INVOCATION_TIMEOUT"]);
    expect((await listen()).events).toEqual([{ type: "start" }, { type: "error", code: "no_connection" }]);
  });

  test("no network is no_connection", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    expect((await listen()).events).toEqual([{ type: "error", code: "no_connection" }]);
  });

  test("a fetch that throws right away is no_connection too", async () => {
    vi.stubGlobal("fetch", () => {
      throw new TypeError("Not allowed");
    });
    expect((await listen()).events).toEqual([{ type: "error", code: "no_connection" }]);
  });

  test("a connection that breaks is no_connection", async () => {
    vi.stubGlobal("fetch", async () => {
      const lines = [line({ type: "start" })];
      return new Response(
        new ReadableStream({
          pull: (controller) => {
            const next = lines.shift();
            if (next) controller.enqueue(encode(next));
            else controller.error(new TypeError("network error"));
          },
        }),
      );
    });
    expect((await listen()).events).toEqual([{ type: "start" }, { type: "error", code: "no_connection" }]);
  });
});

describe("silence", () => {
  test("35 seconds without a line is no_connection, and the request is stopped", async () => {
    const calls = server([line({ type: "start" }), 20_000, line({ type: "ping" })], { end: false });
    const { events, seconds } = await listen();
    expect(events).toEqual([{ type: "start" }, { type: "error", code: "no_connection" }]);
    expect(seconds).toBeCloseTo(55, 1);
    expect(calls[0].init.signal!.aborted).toBe(true);
  });

  test("half a line doesn't count", async () => {
    server([line({ type: "start" }), 20_000, '{"type":', 20_000, '"ping"}'], { end: false });
    expect((await listen()).seconds).toBeCloseTo(35, 1);
  });

  test("a reading can take 280 seconds, as long as pings come", async () => {
    server([line({ type: "start" }), ...Array(28).fill([10_000, line({ type: "ping" })]).flat(), line({ type: "done", sign })]);
    const { events, seconds } = await listen();
    expect(events.at(-1)).toEqual({ type: "done", sign });
    expect(seconds).toBeCloseTo(280, 1);
  });

  test("a big photo on a slow connection gets time to be sent first", async () => {
    const big = new Blob([new Uint8Array(3_000_000)]);
    server([line({ type: "start" }), line({ type: "done", sign })], { answerAfter: 80_000 });
    const types: string[] = [];
    const done = (async () => {
      for await (const { type } of requestReading(big, new AbortController().signal)) types.push(type);
    })();
    await vi.runAllTimersAsync();
    await done;
    expect(types).toEqual(["start", "done"]);
    server([], { answerAfter: 80_000 });
    expect((await listen()).seconds).toBeCloseTo(35, 0);
  });

  test("a page that was asleep looks at what came meanwhile before it gives up", async () => {
    let wake = () => {};
    const asleep = new Promise<void>((resolve) => (wake = resolve));
    const last = line({ type: "done", sign });
    const parts = [line({ type: "start" }), last.slice(0, 50), last.slice(50)];
    vi.stubGlobal("fetch", async () => {
      return new Response(
        new ReadableStream(
          {
            async pull(controller) {
              if (parts.length === 2) await asleep;
              if (parts.length === 1) await new Promise((resolve) => setTimeout(resolve, 100));
              controller.enqueue(encode(parts.shift()!));
            },
          },
          { highWaterMark: 0 },
        ),
      );
    });
    const events = requestReading(photo, new AbortController().signal);
    expect((await events.next()).value).toEqual({ type: "start" });
    const next = events.next();
    await vi.advanceTimersByTimeAsync(1000);
    // A sleeping page runs no timers. When it wakes up, the clock has moved on and the overdue timer goes first.
    const clock = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => clock() + 90_000);
    await vi.advanceTimersByTimeAsync(34_000);
    wake();
    await vi.advanceTimersByTimeAsync(100);
    expect((await next).value).toEqual({ type: "done", sign });
    vi.restoreAllMocks();
  });
});

describe("an abort", () => {
  test("ends it at once while the server is silent, without an error", async () => {
    const calls = server([line({ type: "start" })], { end: false });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 5000);
    const { events, seconds } = await listen(stop.signal);
    expect(events).toEqual([{ type: "start" }]);
    expect(seconds).toBeCloseTo(5, 1);
    expect(calls[0].init.signal!.aborted).toBe(true);
  });

  test("ends it at once while the photo is still being sent", async () => {
    server([], { answerAfter: 60_000 });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 2000);
    const { events, seconds } = await listen(stop.signal);
    expect(events).toEqual([]);
    expect(seconds).toBeCloseTo(2, 1);
  });

  test("ends it at once even if the browser doesn't stop the request", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 2000);
    expect(await listen(stop.signal)).toEqual({ events: [], seconds: 2 });
  });

  test("between two events that came together, the second one isn't given", async () => {
    server([line({ type: "start" }) + line({ type: "restart" }) + line({ type: "done", sign })]);
    const stop = new AbortController();
    expect((await listen(stop.signal, () => stop.abort())).events).toEqual([{ type: "start" }]);
  });

  test("from before the start sends nothing", async () => {
    const calls = server([line({ type: "start" })]);
    expect((await listen(AbortSignal.abort())).events).toEqual([]);
    expect(calls).toEqual([]);
  });

  test("leaving the loop stops the request too, and no timer is left", async () => {
    const calls = server([line({ type: "start" })], { end: false });
    for await (const event of requestReading(photo, new AbortController().signal)) {
      expect(event.type).toBe("start");
      break;
    }
    expect(calls[0].init.signal!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("canReadLive", () => {
  const answer = (body: BodyInit, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));

  test("gives the server's answer, never a saved one", async () => {
    answer('{"live":false}');
    expect(await canReadLive()).toBe(false);
    expect(fetch).toHaveBeenCalledWith("/api/read", expect.objectContaining({ cache: "no-store" }));
    answer('{"live":true}');
    expect(await canReadLive()).toBe(true);
  });

  test("is true when the server can't be reached or says something else", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await canReadLive()).toBe(true);
    for (const [body, status] of [["<h1>Oops</h1>", 500], ["null", 200], ["{}", 200], ['{"live":false}', 500]] as const) {
      answer(body, status);
      expect(await canReadLive()).toBe(true);
    }
  });

  test("doesn't wait long for a silent server, and ends at once on an abort", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    let answers = 0;
    const count = () => answers++;
    void canReadLive().then(count);
    await vi.advanceTimersByTimeAsync(5000);
    expect(answers).toBe(1);
    const stop = new AbortController();
    void canReadLive(stop.signal).then(count);
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(answers).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

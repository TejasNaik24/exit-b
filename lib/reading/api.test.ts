import { after as nextAfter } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { GET, maxDuration, POST } from "../../app/api/read/route";
import { reading } from "../sign/fixtures/readings";
import type { ReadEvent } from "./events";
import { googleEvents } from "./fixtures/google";
import { requestReading } from "./request";
import { after, pretendGemini, refuse, stream, type Answer } from "./testGemini";

vi.mock("next/server", () => ({ after: vi.fn() }));

const { reading: hotel, sign } = reading("second/01");
const text = JSON.stringify(hotel);
const good = stream(googleEvents(text));
const silent = stream(googleEvents(text).slice(0, 9), { end: "silent" });

const jpeg = (size = 2000) => {
  const bytes = new Uint8Array(size).fill(0x61);
  bytes.set([0xff, 0xd8]);
  return bytes;
};

let log: MockInstance;
beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test");
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  for (const level of ["warn", "error", "info", "debug"] as const) vi.spyOn(console, level).mockImplementation(log as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(nextAfter).mockClear();
});

function network(...answers: Answer[]) {
  const { asked, fetch } = pretendGemini(...answers);
  vi.stubGlobal("fetch", fetch);
  return asked;
}

const ask = (body: BodyInit | null, headers: Record<string, string> = {}, signal?: AbortSignal) =>
  new Request("http://localhost:3000/api/read", {
    method: "POST",
    body,
    headers: { "content-type": "image/jpeg", ...headers },
    signal,
    duplex: "half",
  } as RequestInit);

const linesOf = (body: string) => body.trimEnd().split("\n").map((line) => JSON.parse(line) as ReadEvent);
const isLast = ({ type }: ReadEvent) => type === "done" || type === "error";

/** What was logged, as one text per line. */
const logged = () => log.mock.calls.map((each) => each.join(" "));

/** A body that counts what is read of it. It never ends by itself. */
function endless(first: Uint8Array, chunk = new Uint8Array(65_536)) {
  const read = { bytes: 0 };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const next = read.bytes === 0 ? first : chunk;
        read.bytes += next.length;
        controller.enqueue(next);
      },
    },
    { highWaterMark: 0 },
  );
  return { body, read };
}

/** A body of unknown size. What was read of it is gone from `parts`. */
const inParts = (parts: Uint8Array[]) =>
  new ReadableStream<Uint8Array>(
    { pull: (controller) => (parts.length ? controller.enqueue(parts.shift()!) : controller.close()) },
    { highWaterMark: 0 },
  );

describe("POST /api/read", () => {
  test("answers with one event per line, and logs one line", async () => {
    const asked = network(good);
    const answer = await POST(ask(jpeg()));
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("application/x-ndjson");
    expect(answer.headers.get("cache-control")).toBe("no-store, no-transform");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    const body = await answer.text();
    // Some browsers hold back the first kilobyte.
    expect(body.indexOf("\n")).toBeGreaterThanOrEqual(1024);
    const events = linesOf(body);
    expect(events[0]).toEqual({ type: "start" });
    expect(events.at(-1)).toEqual({ type: "done", sign });
    expect(events.filter(isLast)).toHaveLength(1);
    expect(events.filter(({ type }) => type === "item")).toHaveLength(
      hotel.nodes.length + hotel.edges.length + hotel.doors.length + hotel.printedRoutes.length + hotel.unsure.length,
    );
    expect(Buffer.from(asked[0].body.input[0].data, "base64").equals(jpeg())).toBe(true);
    expect(logged()).toEqual([expect.stringMatching(/^read: done after \d+\.\d s$/)]);
  });

  test("sends each event when it happens, not at the end", async () => {
    network(silent);
    const reader = (await POST(ask(jpeg()))).body!.getReader();
    let heard = "";
    while (!heard.includes("Tracing the hallways")) heard += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
  });

  test("checks the region before it touches the photo", async () => {
    const asked = network(good);
    const { body, read } = endless(jpeg());
    const answer = await POST(ask(body, { "x-vercel-ip-country": "FR" }));
    expect(answer.status).toBe(403);
    expect(linesOf(await answer.text())).toEqual([{ type: "error", code: "region" }]);
    expect(read.bytes).toBe(0);
    expect(asked).toEqual([]);
    expect(logged()).toEqual([expect.stringMatching(/^read: region after \d+\.\d s$/)]);
  });

  test("refuses a photo over 4.4 MB without reading it, if its size is known", async () => {
    const asked = network(good);
    const { body, read } = endless(jpeg());
    const answer = await POST(ask(body, { "content-length": "4400001" }));
    expect(answer.status).toBe(413);
    expect(linesOf(await answer.text())).toEqual([{ type: "error", code: "photo_too_big" }]);
    expect(read.bytes).toBe(0);
    expect(asked).toEqual([]);
  });

  test("gives up on an upload that never ends", async () => {
    const asked = network(good);
    const { body, read } = endless(jpeg());
    const answer = await POST(ask(body));
    expect(answer.status).toBe(413);
    expect(linesOf(await answer.text())).toEqual([{ type: "error", code: "photo_too_big" }]);
    expect(read.bytes).toBeLessThan(21_000_000);
    expect(asked).toEqual([]);
    expect(logged()).toEqual([expect.stringMatching(/^read: photo_too_big after \d+\.\d s$/)]);
  });

  test("takes exactly 4.4 MB", async () => {
    network(good);
    const events = linesOf(await (await POST(ask(jpeg(4_400_000)))).text());
    expect(events.at(-1)?.type).toBe("done");
  });

  test.each([
    ["a PNG", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])],
    ["a web page", new TextEncoder().encode("<!DOCTYPE html>")],
    ["half of a JPEG's first two bytes", new Uint8Array([0xff])],
    ["nothing", new Uint8Array()],
  ])("refuses %s", async (_name, bytes) => {
    const asked = network(good);
    const answer = await POST(ask(bytes));
    expect(answer.status).toBe(400);
    expect(linesOf(await answer.text())).toEqual([{ type: "error", code: "bad_photo" }]);
    expect(asked).toEqual([]);
    expect(logged()).toEqual([expect.stringMatching(/^read: bad_photo after \d+\.\d s$/)]);
  });

  test.each<[string, string, Uint8Array, number]>([
    ["isn't a JPEG", "bad_photo", new Uint8Array([0x89, 0x50]), 20],
    ["turns out to be over 4.4 MB", "photo_too_big", jpeg(), 90],
  ])("takes all of an upload that %s before it refuses", async (_name, code, first, more) => {
    network();
    const parts = [first, ...Array<Uint8Array>(more).fill(new Uint8Array(65_536))];
    const answer = await POST(ask(inParts(parts)));
    expect(linesOf(await answer.text())).toEqual([{ type: "error", code }]);
    // Chrome listens only once it has sent everything, and a rest would block the next request on that connection.
    expect(parts).toEqual([]);
  });

  test("puts a photo together that comes in parts", async () => {
    const asked = network(good);
    const photo = jpeg(150_000).map((byte, i) => (i < 2 ? byte : i % 251));
    const parts = [photo.slice(0, 1), photo.slice(1, 2), photo.slice(2, 70_000), photo.slice(70_000)];
    expect(linesOf(await (await POST(ask(inParts(parts)))).text()).at(-1)?.type).toBe("done");
    expect(Buffer.from(asked[0].body.input[0].data, "base64").equals(photo)).toBe(true);
  });

  test.each(["text/plain", "application/octet-stream", "image/png"])("refuses a photo that says it's %s", async (type) => {
    // Another site's page can send text without asking, but not image/jpeg. So it can't use up our readings.
    const { body, read } = endless(jpeg());
    expect((await POST(ask(body, { "content-type": type }))).status).toBe(400);
    expect(read.bytes).toBe(0);
  });

  test("an upload that breaks off is a cancel, and Gemini isn't asked", async () => {
    const asked = network(good);
    const body = new ReadableStream({ pull: (controller) => controller.error(new Error("aborted")) });
    await POST(ask(body));
    expect(asked).toEqual([]);
    expect(logged()).toEqual([expect.stringMatching(/^read: cancelled after \d+\.\d s, Gemini wasn't asked$/)]);
  });
});

describe("the last event", () => {
  const readAll = async (...answers: Answer[]) => {
    network(...answers);
    return linesOf(await (await POST(ask(jpeg()))).text());
  };
  const broken = stream(googleEvents(JSON.stringify({ ...hotel, edges: [{ from: "J1", to: "J99" }] })));
  const other = { ...hotel, isEvacuationMap: false, mapCorners: null, youAreHere: null, nodes: [], edges: [], doors: [] };

  test.each<[string, Answer[], RegExp]>([
    ["busy", [refuse(503, "service_unavailable")], /^read: busy after \d+\.\d s, Gemini said 503 service_unavailable$/],
    ["server", [refuse(400, "invalid_request")], /^read: server after \d+\.\d s, Gemini said 400 invalid_request$/],
    ["no_connection", [stream(googleEvents(text).slice(0, 40), { end: "cut" })], /^read: no_connection after \d+\.\d s, /],
    ["unusable", [broken, broken], /^read: unusable after \d+\.\d s$/],
    ["not_a_map", [stream(googleEvents(JSON.stringify(other)))], /^read: not_a_map after \d+\.\d s$/],
  ])("is %s, once", async (code, answers, line) => {
    const events = await readAll(...answers);
    expect(events.at(-1)).toEqual({ type: "error", code });
    expect(events.filter(isLast)).toHaveLength(1);
    expect(logged()).toEqual([expect.stringMatching(line)]);
  });

  test("says when the day's readings start again", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-31T20:00:00Z"), toFake: ["Date"] });
    const events = await readAll(refuse(429, "too_many_requests", "limit: 20 requests per day on Free Tier"));
    expect(events.at(-1)).toEqual({ type: "error", code: "daily_limit", resetsAt: "2027-01-01T08:00:00.000Z" });
  });

  test("comes after a restart if the second answer is fine", async () => {
    const events = await readAll(broken, good);
    expect(events.at(-1)).toEqual({ type: "done", sign });
    expect(events.filter(({ type }) => type === "restart")).toHaveLength(1);
    expect(logged()).toEqual([expect.stringMatching(/^read: done after \d+\.\d s$/)]);
  });

  test("is server when there's no key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect((await readAll()).at(-1)).toEqual({ type: "error", code: "server" });
    expect(logged()).toEqual([expect.stringMatching(/^read: server after \d+\.\d s, no Gemini key$/)]);
  });
});

describe("the time limit", () => {
  test("is ours before it is Vercel's, with a ping every 10 seconds until then", async () => {
    vi.useFakeTimers();
    const asked = network(after(600_000, good));
    const body = (await POST(ask(jpeg()))).text();
    await vi.advanceTimersByTimeAsync(284_900);
    expect(asked[0].stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(asked[0].stopped).toBe(true);
    const events = linesOf(await body);
    expect(events).toEqual([{ type: "start" }, ...Array(28).fill({ type: "ping" }), { type: "error", code: "too_slow" }]);
    expect(logged()).toEqual(["read: too_slow after 285.0 s, Gemini request stopped"]);
    expect(vi.getTimerCount()).toBe(0);
    expect(maxDuration).toBe(300);
  });
});

describe("a cancel", () => {
  const line = expect.stringMatching(/^read: cancelled after \d+\.\d s, Gemini request stopped$/);

  test.each(["the browser's request ends", "the answer isn't wanted any more", "both"])("stops the Gemini request when %s", async (how) => {
    const asked = network(silent);
    const gone = new AbortController();
    const answer = await POST(ask(jpeg(), {}, gone.signal));
    const reader = answer.body!.getReader();
    await reader.read();
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].stopped).toBe(false);
    if (how !== "the answer isn't wanted any more") gone.abort();
    if (how !== "the browser's request ends") await reader.cancel();
    await vi.waitFor(() => expect(logged()).toEqual([line]));
    expect(asked[0].stopped).toBe(true);
  });

  test("before the photo was read asks nothing", async () => {
    const asked = network(good);
    const answer = await POST(ask(jpeg(), {}, AbortSignal.abort()));
    await answer.text().catch(() => {});
    expect(asked).toEqual([]);
    expect(logged()).toEqual([expect.stringMatching(/^read: cancelled after \d+\.\d s, Gemini wasn't asked$/)]);
  });

  test("leaves no timer behind", async () => {
    vi.useFakeTimers();
    network(after(600_000, good));
    const answer = await POST(ask(jpeg()));
    await vi.advanceTimersByTimeAsync(12_345);
    await answer.body!.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(logged()).toEqual(["read: cancelled after 12.3 s, Gemini request stopped"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("the server is asked to stay until the line is written", async () => {
    network(silent);
    const answer = await POST(ask(jpeg()));
    expect(nextAfter).toHaveBeenCalledTimes(1);
    const over = vi.mocked(nextAfter).mock.calls[0][0] as Promise<void>;
    let linesThen = -1;
    void over.then(() => (linesThen = logged().length));
    await answer.body!.cancel();
    await over;
    expect(linesThen).toBe(1);
  });
});

describe("GET /api/read", () => {
  test.each([
    ["US", true],
    ["DE", false],
  ])("from %s: %s, and never saved", async (country, live) => {
    const answer = await GET(new Request("http://localhost:3000/api/read", { headers: { "x-vercel-ip-country": country } }));
    expect(await answer.json()).toEqual({ live });
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(logged()).toEqual([]);
  });
});

describe("the browser and the server together", () => {
  test("the photo goes in, and the checked sign comes out", async () => {
    const { asked, fetch: google } = pretendGemini(good);
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      input === "/api/read" ? POST(new Request("http://localhost:3000/api/read", { ...init, duplex: "half" } as RequestInit)) : google(input, init),
    );
    const events: ReadEvent[] = [];
    for await (const event of requestReading(new Blob([jpeg()]), new AbortController().signal)) events.push(event);
    expect(events[0]).toEqual({ type: "start" });
    expect(events.at(-1)).toEqual({ type: "done", sign });
    expect(asked).toHaveLength(1);
  });
});

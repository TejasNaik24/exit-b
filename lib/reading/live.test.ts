import { inspect } from "node:util";
import { afterEach, describe, expect, test, vi } from "vitest";
import { reading, SAVED } from "../sign/fixtures/readings";
import { parseSign } from "../sign/schema";
import { SIGN_KEYS, SIGN_LISTS, type Piece, type ReadEvent } from "./events";
import { googleEvents, HEADINGS } from "./fixtures/google";
import { liveRead, READER, ReadError } from "./live";
import type { Recorded } from "./rhythm";
import { after, offline, pretendGemini, refuse, stream, type Answer } from "./testGemini";

const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from("a photo nobody may see".repeat(20))]);
const secret = photo.toString("base64").slice(0, 60);

const { reading: hotel, sign } = reading("second/01");
const text = JSON.stringify(hotel);
const good = stream(googleEvents(text));
/** One hallway names a point that doesn't exist, so the whole map can't be trusted. */
const broken = { ...hotel, floorLabel: "wrong", edges: [...hotel.edges, { from: "J1", to: "J99" }] };
const unusable = stream(googleEvents(JSON.stringify(broken)));

const isPiece = (event: ReadEvent): event is Piece => event.type === "value" || event.type === "item";
const piecesOf = (answer: Record<string, unknown>): Piece[] =>
  SIGN_KEYS.filter((key) => key in answer).flatMap((key): Piece[] =>
    (SIGN_LISTS as readonly string[]).includes(key)
      ? (answer[key] as unknown[]).map((value, index) => ({ type: "item", list: key, index, value }))
      : [{ type: "value", key, value: answer[key] }],
  );

type Options = Omit<NonNullable<Parameters<typeof liveRead>[3]>, "gemini"> & {
  signal?: AbortSignal;
  onEvent?: (event: ReadEvent) => void;
};

async function read(answers: Answer[], { signal = new AbortController().signal, onEvent, ...options }: Options = {}) {
  const network = pretendGemini(...answers);
  const events: ReadEvent[] = [];
  const send = (event: ReadEvent) => {
    events.push(event);
    onEvent?.(event);
  };
  const result = await liveRead(photo, send, signal, { gemini: network.gemini, ...options }).catch((error: unknown) => error);
  return { result, events, asked: network.asked };
}

/** The same answer with something extra in front. */
const withExtra =
  (answer: Answer, extra: string): Answer =>
  async (signal) =>
    new Response(extra + (await (await answer(signal)).text()), { headers: { "content-type": "text/event-stream" } });

afterEach(() => void vi.useRealTimers());

describe("a good reading", () => {
  test("sends every part as it comes, and returns the checked sign", async () => {
    for (const { reading: answer } of SAVED) {
      const { result, events, asked } = await read([stream(googleEvents(JSON.stringify(answer)))]);
      expect(result).toEqual(parseSign(answer));
      expect(events.filter(isPiece)).toEqual(piecesOf(answer));
      expect(asked).toHaveLength(1);
    }
  });

  test("sends the headings while Gemini thinks, and null for a long one", async () => {
    const { events } = await read([good]);
    const first = events.findIndex(isPiece);
    expect(events.slice(0, first)).toEqual(
      HEADINGS.map((heading) => ({ type: "thinking", heading: heading.length < 60 ? heading : null })),
    );
    expect(events.slice(first).every(isPiece)).toBe(true);
    expect(HEADINGS.some((heading) => heading.length >= 60)).toBe(true);
  });

  test("works without any headings", async () => {
    const { result, events } = await read([stream(googleEvents(text, { headings: null }))]);
    expect(result).toEqual(sign);
    expect(events).toEqual(piecesOf(hotel));
  });

  test("asks once, for a stream, and with the model in READER", async () => {
    const { asked } = await read([good]);
    expect(READER).toEqual({ model: "gemini-helium", thinking: "low" });
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toMatch(/\/v1\/interactions$/);
    expect(asked[0].body).toMatchObject({
      model: "gemini-helium",
      store: false,
      stream: true,
      generation_config: { thinking_level: "low", thinking_summaries: "auto" },
      response_format: { type: "text", mime_type: "application/json" },
    });
    expect(asked[0].body.input[0]).toMatchObject({ type: "image", data: photo.toString("base64"), mime_type: "image/jpeg" });
  });

  test("the whole answer can be inside step.start", async () => {
    const all = googleEvents(text, { rhythm: { seconds: 1, thoughts: [], text: [[0.5, 1]] } });
    expect(all.filter(({ event }) => event.event_type === "step.delta")).toEqual([]);
    const { result, events } = await read([stream(all)]);
    expect(result).toEqual(sign);
    expect(events).toEqual(piecesOf(hotel));
  });

  test("the answer can also come only in step.delta", async () => {
    const moved = googleEvents(text).flatMap(({ at, event }): { at: number; event: unknown }[] => {
      if (event.event_type !== "step.start" || event.step.type !== "model_output") return [{ at, event }];
      const [first] = event.step.content!;
      return [
        { at, event: { ...event, step: { type: "model_output" } } },
        { at, event: { event_type: "step.delta", index: event.index, delta: first } },
      ];
    });
    expect((await read([stream(moved)])).result).toEqual(sign);
  });

  test.each([1, 37, 1000])("the network can cut it every %i bytes, also inside a Japanese letter", async (bytes) => {
    const japanese = { ...hotel, floorLabel: "避難経路図 2階 🚪", unsure: ["非常口"] };
    const { result, events } = await read([stream(googleEvents(JSON.stringify(japanese)), { bytes })]);
    expect(result).toEqual(parseSign(japanese));
    expect(events.filter(isPiece)).toEqual(piecesOf(japanese));
  });

  test("is over with Gemini's last event, even if the connection stays open", async () => {
    const { result } = await read([stream(googleEvents(text), { end: "silent" })]);
    expect(result).toEqual(sign);
  });

  test("leaves out parts that don't pass the schema, so they never get drawn", async () => {
    const odd = {
      ...hotel,
      floorLabel: 2,
      youAreHere: [900, 500],
      doors: [hotel.doors[0], { point: [5000, 1], label: null, edge: null }, { label: "204" }, hotel.doors[1]],
      printedRoutes: "none",
      more: [1],
    };
    const { result, events } = await read([stream(googleEvents(JSON.stringify(odd)))]);
    expect(result).toMatchObject({ floorLabel: null, dropped: { doors: 2 } });
    const pieces = events.filter(isPiece);
    expect(pieces.filter((piece) => piece.type === "item" && piece.list === "doors")).toEqual([
      { type: "item", list: "doors", index: 0, value: hotel.doors[0] },
      { type: "item", list: "doors", index: 3, value: hotel.doors[1] },
    ]);
    expect(pieces.map((piece) => piece.type === "value" && piece.key).filter(Boolean)).toEqual(["isEvacuationMap", "mapCorners", "youAreHere"]);
  });

  test.each(["constructor", "toString", "__proto__", "notes"])("doesn't trip over an extra key called %s", async (key) => {
    const odd = `${text.slice(0, -1)},${JSON.stringify(key)}:"odd"}`;
    const { result, events } = await read([stream(googleEvents(odd))]);
    expect(result).toEqual(sign);
    expect(events.filter(isPiece)).toEqual(piecesOf(hotel));
  });

  test.each([
    ["a code block", `\`\`\`json\n${text}\n\`\`\`\n`],
    ["words around it", `Here is the map:\n${text}\nI hope this helps.`],
  ])("takes the answer out of %s, without asking again", async (_name, wrapped) => {
    const { result, asked } = await read([stream(googleEvents(wrapped))]);
    expect(result).toEqual(sign);
    expect(asked).toHaveLength(1);
  });

  test("doesn't trip over an empty event", async () => {
    const { result } = await read([withExtra(good, "data: null\n\n")]);
    expect(result).toEqual(sign);
  });

  test("returns a photo that isn't a map as such", async () => {
    const other = { ...hotel, isEvacuationMap: false, mapCorners: null, youAreHere: null, nodes: [], edges: [], doors: [] };
    const { result } = await read([stream(googleEvents(JSON.stringify(other)))]);
    expect(result).toMatchObject({ isEvacuationMap: false, nodes: [] });
  });
});

describe("when it goes wrong", () => {
  const daily = "Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier). Please retry in 6h25m34s.";
  const inside = (code: string, message = `About ${secret}`, before = 9) =>
    stream([...googleEvents(text).slice(0, before), { event: { event_type: "error", error: { code, message } } }], { end: "cut" });

  test.each<[string, string, Answer]>([
    ["daily_limit", "refused", refuse(429, "too_many_requests", daily)],
    ["daily_limit", "refused with its own code", refuse(429, "quota_exceeded")],
    ["daily_limit", "inside the stream", inside("too_many_requests", daily)],
    ["daily_limit", "inside the stream with its own code", inside("quota_exceeded")],
    ["daily_limit", "as the very first event", inside("too_many_requests", daily, 0)],
    ["busy", "refused, 503", refuse(503, "service_unavailable")],
    ["busy", "refused, 503 with a web page", () => new Response("<h1>Busy</h1>", { status: 503 })],
    ["busy", "refused, 500", refuse(500, "api_error")],
    ["busy", "too many in a minute", refuse(429, "too_many_requests", "Please retry in 12s.")],
    ["busy", "inside the stream", inside("service_unavailable")],
    ["busy", "inside the stream, too many in a minute", inside("rate_limit_exceeded")],
    ["busy", "inside the stream, Google's own fault", inside("api_error")],
    ["too_slow", "refused, 504", refuse(504, "deadline_exceeded")],
    ["too_slow", "inside the stream", inside("gateway_timeout", "Deadline expired before operation could complete.")],
    ["server", "a bad request", refuse(400, "invalid_request")],
    ["server", "a wrong key", refuse(401, "authentication")],
    ["server", "no such model", refuse(404, "model_not_found")],
    ["server", "inside the stream, a code we don't know", inside("safety")],
    ["server", "inside the stream, without a code", stream([{ event: { event_type: "error" } }])],
    ["no_connection", "no network", offline],
    ["no_connection", "the stream just ends", stream(googleEvents(text).slice(0, 60), { end: "cut" })],
    ["no_connection", "everything but the last event", stream(googleEvents(text).slice(0, -1))],
    ["no_connection", "the connection breaks", stream(googleEvents(text).slice(0, 60), { end: "drop" })],
  ])("%s: %s. One request, and nothing of Google's error gets out", async (code, _name, answer) => {
    const { result, asked } = await read([answer]);
    expect(result).toBeInstanceOf(ReadError);
    expect(result).toMatchObject({ code });
    expect(asked).toHaveLength(1);
    // readSign would wait and ask again because of a status, and throw the cause instead of our error.
    expect(result).not.toHaveProperty("status");
    expect((result as Error).cause).toBeUndefined();
    const shown = inspect(result, { depth: null });
    for (const word of ["/9j/", secret, "About", "Free Tier", "Deadline"]) expect(shown).not.toContain(word);
  });

  test.each(["cut", "drop"] as const)("the SDK doesn't go on by itself either, even if Google offers it (%s)", async (end) => {
    const offer = { event_type: "interaction.status_update", interaction_id: "v1_pretend", continuation_token: "more" };
    const events = [...googleEvents(text).slice(0, 9), { event: { ...offer, status: "in_progress" } }];
    const { result, asked } = await read([stream(events, { end }), good]);
    expect(result).toMatchObject({ code: "no_connection" });
    expect(asked).toHaveLength(1);
  });

  test("names Google's code in the log only if it looks like one", async () => {
    const odd = refuse(400, `The key AIza${secret} isn't allowed`);
    expect((await read([odd])).result).toMatchObject({ code: "server", message: "server: Gemini said 400" });
    expect((await read([inside(`no such code: ${secret}`)])).result).toMatchObject({ message: "server: Gemini said 400" });
    expect((await read([refuse(400, "invalid_request")])).result).toMatchObject({ message: "server: Gemini said 400 invalid_request" });
  });

  test("without a key it's our server's fault, and Google isn't asked", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const error = await liveRead(photo, () => {}, new AbortController().signal).catch((thrown: unknown) => thrown);
    vi.unstubAllEnvs();
    expect(error).toMatchObject({ code: "server", message: "server: no Gemini key" });
  });
});

describe("the second try", () => {
  const split = (events: ReadEvent[]) => {
    const at = events.findIndex(({ type }) => type === "restart");
    return [events.slice(0, at), events.slice(at + 1)];
  };

  test("clears the drawing and starts over", async () => {
    const { result, events, asked } = await read([unusable, good]);
    expect(result).toEqual(sign);
    expect(asked).toHaveLength(2);
    expect(asked[1].body.input[1].text).toContain("Your last answer was rejected");
    expect(asked[1].body).toMatchObject({ stream: true, generation_config: { thinking_summaries: "auto" } });
    expect(events.filter(({ type }) => type === "restart")).toHaveLength(1);
    const [before, behind] = split(events);
    expect(before.filter(isPiece)).toEqual(piecesOf(broken));
    expect(behind.filter(isPiece)).toEqual(piecesOf(hotel));
    expect(behind.filter(({ type }) => type === "thinking")).toHaveLength(HEADINGS.length);
  });

  test("leaves nothing behind when the first answer stopped in the middle of a word", async () => {
    const half = stream(googleEvents(text.slice(0, text.indexOf('"nodes"') + 200)));
    const { result, events } = await read([half, good]);
    expect(result).toEqual(sign);
    expect(split(events)[1].filter(isPiece)).toEqual(piecesOf(hotel));
  });

  test("comes after an answer that Gemini didn't finish", async () => {
    const { result, asked } = await read([stream(googleEvents(text, { status: "incomplete" })), good]);
    expect(result).toEqual(sign);
    expect(asked).toHaveLength(2);
  });

  test("is the last one", async () => {
    const { result, events, asked } = await read([unusable, unusable, good]);
    expect(result).toMatchObject({ code: "unusable" });
    expect(asked).toHaveLength(2);
    expect(events.filter(({ type }) => type === "restart")).toHaveLength(1);
  });

  test("never comes when it's turned off", async () => {
    const { result, events, asked } = await read([unusable, good], { secondTry: false });
    expect(result).toMatchObject({ code: "unusable" });
    expect(asked).toHaveLength(1);
    expect(events.some(({ type }) => type === "restart")).toBe(false);
  });

  test.each([
    [149, 2],
    [151, 1],
  ])("after %i seconds there are %i requests in all", async (seconds, count) => {
    vi.useFakeTimers();
    const reading = read([after(seconds * 1000, unusable), good]);
    await vi.advanceTimersByTimeAsync(seconds * 1000 + 100);
    const { result, asked } = await reading;
    expect(asked).toHaveLength(count);
    if (count === 2) expect(result).toEqual(sign);
    else expect(result).toMatchObject({ code: "unusable" });
  });
});

describe("stopping", () => {
  const silent = stream(googleEvents(text).slice(0, 9), { end: "silent" });
  const busy = { type: "thinking", heading: HEADINGS[3] };

  test.each(["cancelled", "too_slow"] as const)("%s: stops the Gemini request", async (code) => {
    const stop = new AbortController();
    const { result, asked, events } = await read([silent], {
      signal: stop.signal,
      onEvent: (event) => event.type === "thinking" && event.heading === busy.heading && stop.abort(new ReadError(code)),
    });
    expect(result).toMatchObject({ code, message: `${code}: Gemini request stopped` });
    expect(events.at(-1)).toEqual(busy);
    expect(asked).toHaveLength(1);
    expect(asked[0].stopped).toBe(true);
  });

  test("is over for us even if the connection doesn't notice", async () => {
    const deaf: Answer[] = [
      () => new Response(new ReadableStream({}), { headers: { "content-type": "text/event-stream" } }),
      () => new Promise(() => {}),
    ];
    for (const answer of deaf) {
      const stop = new AbortController();
      const reading = read([answer], { signal: stop.signal });
      await new Promise((done) => setTimeout(done, 20));
      stop.abort(new ReadError("too_slow"));
      const end = await Promise.race([reading, new Promise((done) => setTimeout(done, 500, "still waiting"))]);
      expect(end).toMatchObject({ result: { code: "too_slow" } });
    }
  });

  test("stops a request that Google hasn't answered at all", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    setTimeout(() => stop.abort(new ReadError("too_slow")), 285_000);
    const reading = read([after(600_000, good)], { signal: stop.signal });
    await vi.advanceTimersByTimeAsync(285_000);
    const { result, asked } = await reading;
    expect(result).toMatchObject({ code: "too_slow" });
    expect(asked[0].stopped).toBe(true);
  });

  test.each([
    ["a plain abort", undefined, "cancelled"],
    ["a time limit", new DOMException("The operation timed out.", "TimeoutError"), "too_slow"],
    ["Next.js, when the browser is gone", Object.assign(new Error("aborted"), { name: "ResponseAborted" }), "cancelled"],
  ])("understands %s", async (_name, reason, code) => {
    const stop = new AbortController();
    const { result } = await read([silent], { signal: stop.signal, onEvent: () => stop.abort(reason) });
    expect(result).toMatchObject({ code });
  });

  test("doesn't ask Gemini when it's already over", async () => {
    const { result, asked, events } = await read([good], { signal: AbortSignal.abort() });
    expect(result).toMatchObject({ code: "cancelled", message: "cancelled: Gemini wasn't asked" });
    expect(asked).toEqual([]);
    expect(events).toEqual([]);
  });
});

describe("recording", () => {
  test("notes every event with its time, without the photo, IDs and signatures", async () => {
    vi.useFakeTimers();
    const recording: Recorded[] = [];
    const reading = read([after(1500, good)], { secondTry: false, record: (event) => recording.push(event) });
    await vi.advanceTimersByTimeAsync(2000);
    expect((await reading).result).toEqual(sign);
    expect(recording).toHaveLength(googleEvents(text).length);
    expect(recording.every(({ at }) => at >= 1500 && at <= 2000)).toBe(true);
    const all = JSON.stringify(recording);
    expect(all).not.toContain("v1_pretend");
    expect(all).not.toContain('"pretend"');
    expect(all).not.toContain(secret);
    expect(all).toContain("Tracing the hallways");
  });
});

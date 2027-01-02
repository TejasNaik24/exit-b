import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MODES, startFakeGemini, type Mode } from "../../scripts/fake-gemini";
import { crop } from "../sign/fixtures/crop";
import { reading } from "../sign/fixtures/readings";
import type { ReadEvent } from "./events";
import { liveRead, ReadError } from "./live";
import { SLOW_RHYTHM } from "./fixtures/google";

// The app's own reading against the pretend Gemini, over a real socket and with the real @google/genai package.

const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from("a photo nobody may see".repeat(2000))]);
const SECONDS = 0.05;

let gemini: Awaited<ReturnType<typeof startFakeGemini>>;
let lines: string[];

beforeEach(async () => {
  lines = [];
  gemini = await startFakeGemini({ port: 0, rhythm: SLOW_RHYTHM, log: (line) => lines.push(line) });
  vi.stubEnv("GOOGLE_GEMINI_BASE_URL", gemini.url);
  vi.stubEnv("GEMINI_API_KEY", "fake");
});
afterEach(async () => {
  await gemini.stop();
  vi.unstubAllEnvs();
});

const set = async (query: string) => {
  const answer = await fetch(`${gemini.url}/set?${query}`);
  return { status: answer.status, headers: answer.headers, body: await answer.text() };
};

async function read(signal = new AbortController().signal, onEvent?: (event: ReadEvent) => void) {
  const events: ReadEvent[] = [];
  const began = performance.now();
  const result = await liveRead(
    photo,
    (event) => {
      events.push(event);
      onEvent?.(event);
    },
    signal,
  ).catch((error: unknown) => error);
  return { result, events, seconds: (performance.now() - began) / 1000 };
}

const types = (events: ReadEvent[]) => new Set(events.map(({ type }) => type));

describe("each mode, as the app sees it", () => {
  const sign = crop(reading("second/01").sign, "hotel", 900); // The hotel as the app has it.

  test.each<[Mode, object, number]>([
    ["ok", { floorLabel: sign.floorLabel, nodes: sign.nodes }, 1],
    ["no_headings", { nodes: sign.nodes }, 1],
    ["burst", { nodes: sign.nodes }, 1],
    ["not_a_map", { isEvacuationMap: false, nodes: [] }, 1],
    ["unusable_once", { nodes: sign.nodes }, 2],
    ["unusable_twice", { code: "unusable" }, 2],
    ["cut", { code: "no_connection" }, 1],
    ["busy", { code: "busy" }, 1],
    ["daily_limit", { code: "daily_limit" }, 1],
    ["daily_limit_inside", { code: "daily_limit" }, 1],
  ])("%s", async (mode, expected, requests) => {
    await set(`mode=${mode}&seconds=${SECONDS}`);
    const { result, events } = await read();
    expect(result).toMatchObject(expected);
    expect(lines).toHaveLength(requests);
    expect(types(events).has("restart")).toBe(requests === 2);
    if (mode === "ok") expect(events.some((event) => event.type === "thinking" && event.heading)).toBe(true);
    if (mode === "ok") expect(events.some((event) => event.type === "thinking" && event.heading === null)).toBe(true);
    if (mode === "no_headings") expect(types(events).has("thinking")).toBe(false);
    if (mode === "cut") expect(types(events).has("item")).toBe(true);
  });

  test("silent: nothing ever comes, and it notices when the app hangs up", async () => {
    await set("mode=silent&seconds=0");
    const stop = new AbortController();
    setTimeout(() => stop.abort(new ReadError("cancelled")), 60);
    const { result, events } = await read(stop.signal);
    expect(result).toMatchObject({ code: "cancelled" });
    expect(events).toEqual([]);
    await vi.waitFor(() => expect(lines).toHaveLength(2));
    expect(lines[1]).toMatch(/^#1 the app hung up after \d+\.\d s$/);
  });

  test("every mode is explained on the page, and tested here", () => {
    expect(Object.keys(MODES)).toHaveLength(11);
  });
});

describe("time", () => {
  test("the parts come one by one, and the whole takes as long as asked", async () => {
    await set("seconds=0.6");
    const times: number[] = [];
    const began = performance.now();
    const { seconds } = await read(undefined, ({ type }) => type === "item" && times.push((performance.now() - began) / 1000));
    expect(seconds).toBeGreaterThan(0.55);
    expect(seconds).toBeLessThan(3); // A busy computer may be late.
    expect(Math.min(...times)).toBeGreaterThan(0.4);
    expect(new Set(times.map((time) => time.toFixed(2))).size).toBeGreaterThan(5);
  });

  test("as a burst, nothing comes before the end", async () => {
    await set("seconds=0.3&mode=burst");
    const times: number[] = [];
    const began = performance.now();
    await read(undefined, () => times.push((performance.now() - began) / 1000));
    expect(Math.min(...times)).toBeGreaterThan(0.29);
  });

  test("it says when the app hangs up in the middle", async () => {
    await set("seconds=8");
    const stop = new AbortController();
    const { result } = await read(stop.signal, () => stop.abort(new ReadError("cancelled")));
    expect(result).toMatchObject({ code: "cancelled", detail: "Gemini request stopped" });
    await vi.waitFor(() => expect(lines).toHaveLength(2));
    expect(lines).toEqual(["#1 asked: second/01, 8 s, ok", expect.stringMatching(/^#1 the app hung up after \d\.\d s$/)]);
  });
});

describe("setting it", () => {
  test("changes only what is given, and says what it is now", async () => {
    expect(gemini.setting).toEqual({ sign: "second/01", seconds: 50, mode: "ok" });
    const { status, headers, body } = await set("mode=busy");
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual({ sign: "second/01", seconds: 50, mode: "busy" });
    expect(headers.get("access-control-allow-origin")).toBe("*");
    expect(JSON.parse((await set("sign=second/12&seconds=5")).body)).toEqual({ sign: "second/12", seconds: 5, mode: "busy" });
  });

  test("uses the chosen sign", async () => {
    await set(`sign=second/12&seconds=${SECONDS}`);
    expect((await read()).result).toMatchObject({ nodes: reading("second/12").sign.nodes });
    expect(lines).toEqual(["#1 asked: second/12, 0.05 s, ok"]);
  });

  test.each(["mode=funny", "sign=third/99", "seconds=soon", "seconds=-1", "seconds=", "seconds=Infinity", "speed=5", "mode=busy&seconds=x"])(
    "refuses %s and changes nothing",
    async (query) => {
      const { status, body } = await set(query);
      expect(status).toBe(400);
      expect(body).toContain("mode");
      expect(gemini.setting).toEqual({ sign: "second/01", seconds: 50, mode: "ok" });
    },
  );

  test("has a page with a link for everything", async () => {
    const page = await (await fetch(gemini.url)).text();
    for (const mode of Object.keys(MODES)) expect(page).toContain(`/set?mode=${mode}"`);
    for (const seconds of [5, 50, 120]) expect(page).toContain(`/set?seconds=${seconds}"`);
    for (const sign of ["second/01", "first/15", "made-up/refuge"]) expect(page).toContain(`/set?sign=${sign}`);
  });

  test("a link on the page leads back to it", async () => {
    const answer = await fetch(`${gemini.url}/set?mode=cut`, { headers: { accept: "text/html" } });
    expect(answer.url).toBe(`${gemini.url}/`);
    expect(await answer.text()).toContain("cut");
  });
});

describe("keeping secrets", () => {
  test("never shows the photo", async () => {
    const print = vi.spyOn(process.stdout, "write");
    await set(`seconds=${SECONDS}&mode=unusable_twice`);
    await read();
    const shown = lines.join("\n") + print.mock.calls.join("\n") + (await (await fetch(gemini.url)).text());
    print.mockRestore();
    expect(shown).not.toContain(photo.toString("base64").slice(0, 30));
  });

  test("refuses every key but the fake one, without showing it", async () => {
    vi.stubEnv("GEMINI_API_KEY", "a-real-key");
    expect((await read()).result).toMatchObject({ code: "server" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("another key");
    expect(lines[0]).not.toContain("a-real-key");
  });

  test("knows only the address the app uses", async () => {
    expect((await fetch(`${gemini.url}/v1/models`)).status).toBe(404);
    expect((await fetch(`${gemini.url}/v1/interactions`)).status).toBe(404);
  });
});

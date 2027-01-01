import { setTimeout as sleep } from "node:timers/promises";
import v8 from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startFakeGemini } from "../../scripts/fake-gemini";
import { liveRead, ReadError } from "./live";
import { SLOW_RHYTHM } from "./fixtures/google";

// Node holds the link from a request to its stop signal only loosely, and can lose it when it cleans up memory. Over a
// long reading that happens many times. Here it's forced, over a real connection to the pretend Gemini.

v8.setFlagsFromString("--expose_gc");
const cleanUp = runInNewContext("gc") as () => void;
const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(500_000, "a photo nobody may see")]);

let gemini: Awaited<ReturnType<typeof startFakeGemini>>;
let log: string[];
beforeEach(async () => {
  log = [];
  gemini = await startFakeGemini({ port: 0, rhythm: SLOW_RHYTHM, log: (line) => log.push(line) });
  vi.stubEnv("GOOGLE_GEMINI_BASE_URL", gemini.url);
  vi.stubEnv("GEMINI_API_KEY", "fake");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await gemini.stop();
});

test.each([
  ["before Gemini answers", "silent"],
  ["while it thinks", "ok"],
  ["while it thinks without a word", "no_headings"],
])("a stop still reaches Gemini after a clean-up, %s", async (_name, mode) => {
  await fetch(`${gemini.url}/set?seconds=50&mode=${mode}`);
  const stop = new AbortController();
  const reading = liveRead(photo, () => {}, stop.signal).catch((error: unknown) => error);
  await vi.waitFor(() => expect(log).toHaveLength(1));
  for (let i = 0; i < 4; i++) {
    await sleep(60);
    cleanUp();
  }
  stop.abort(new ReadError("too_slow"));
  const end = await Promise.race([reading, sleep(800, "still waiting")]);
  expect(end).toMatchObject({ code: "too_slow" });
  await vi.waitFor(() => expect(log[1]).toContain("the app hung up"), 800);
});

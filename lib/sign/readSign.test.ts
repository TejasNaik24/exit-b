import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ModelUnavailableError, readSign, SignReadError, type CreateFn, type ThinkingLevel } from "./readSign";
import { testReading } from "./testFloor";

const photo = { data: Buffer.from("fake photo"), mimeType: "image/jpeg" };
const usage = { total_input_tokens: 3000, total_output_tokens: 2000, total_thought_tokens: 500 };
const good = { status: "completed", output_text: JSON.stringify(testReading()), usage };

// The shape the SDK throws: HTTP status, headers, and the API's error body.
const apiError = (status: number, code: string, headers = {}) =>
  Object.assign(new Error(`${status} ${code}`), {
    status,
    error: { code, message: code },
    headers: new Headers(headers),
  });

// Plays back one answer per call. An Error is thrown, anything else is returned.
function fakeGemini(...answers: (object | Error)[]) {
  const requests: Parameters<CreateFn>[0][] = [];
  const create: CreateFn = async (request) => {
    requests.push(request);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const answer = answers.shift();
    if (!answer) throw new Error("fake Gemini ran out of answers");
    if (answer instanceof Error) throw answer;
    return answer as Awaited<ReturnType<CreateFn>>;
  };
  return { create, requests };
}

const waits: number[] = [];
const sleep = async (ms: number) => {
  waits.push(ms);
  await new Promise((resolve) => setTimeout(resolve, ms));
};

async function read(create: CreateFn, options: { thinking?: ThinkingLevel } = {}) {
  const result = readSign(photo, "test-model", { create, sleep, ...options }).catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  waits.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("readSign", () => {
  test("sends the photo once and returns the checked reading", async () => {
    const { create, requests } = fakeGemini(good);
    const result = await read(create);
    expect(result).toMatchObject({ sign: { floorLabel: "Level 2", warnings: [] }, calls: 1, ms: 1000 });
    expect(result).toMatchObject({ raw: testReading() });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      model: "test-model",
      store: false,
      input: [
        {
          type: "image",
          data: photo.data.toString("base64"),
          mime_type: "image/jpeg",
          resolution: "high",
        },
        { type: "text" },
      ],
      response_format: { type: "text", mime_type: "application/json" },
    });
  });

  test("sends a thinking level only when there is one", async () => {
    const { create, requests } = fakeGemini(good, good);
    await read(create);
    await read(create, { thinking: "low" });
    expect(requests[0]).not.toHaveProperty("generation_config");
    expect(requests[1].generation_config).toEqual({ thinking_level: "low" });
  });

  test("returns Gemini's token counts", async () => {
    expect(await read(fakeGemini(good).create)).toMatchObject({ tokens: { input: 3000, output: 2000, thinking: 500 } });
  });

  test("counts no thinking tokens when Gemini didn't think", async () => {
    const answer = { ...good, usage: { total_input_tokens: 3000, total_output_tokens: 2000 } };
    expect(await read(fakeGemini(answer).create)).toMatchObject({ tokens: { input: 3000, output: 2000, thinking: 0 } });
  });

  // The rejected answer is paid for too.
  test("adds up the tokens of both answers after a retry", async () => {
    const bad = { ...good, output_text: "{ nope" };
    expect(await read(fakeGemini(bad, good).create)).toMatchObject({ tokens: { input: 6000, output: 4000, thinking: 1000 } });
  });

  test("gives no token counts if any answer came without them", async () => {
    const bad = { status: "completed", output_text: "{ nope" };
    expect(await read(fakeGemini(bad, good).create)).toMatchObject({ calls: 2, tokens: null });
  });

  test("retries once with the error when the reading is rejected", async () => {
    const bad = testReading({ edges: [{ from: "J1", to: "X9" }] });
    const { create, requests } = fakeGemini({ ...good, output_text: JSON.stringify(bad) }, good);
    expect(await read(create)).toMatchObject({ calls: 2, ms: 2000 });
    expect(JSON.stringify(requests[1].input)).toContain("X9");
  });

  test.each([
    ["invalid JSON", { status: "completed", output_text: "{ nope" }],
    ["an unfinished answer", { ...good, status: "incomplete" }],
    ["an empty answer", { status: "completed" }],
  ])("retries once after %s", async (_name, bad) => {
    const { create, requests } = fakeGemini(bad, good);
    expect(await read(create)).toMatchObject({ calls: 2 });
    expect(requests).toHaveLength(2);
  });

  test("gives up after the second rejected reading and keeps the raw text", async () => {
    const bad = { status: "completed", output_text: "{ nope" };
    const { create, requests } = fakeGemini(bad, bad, good);
    const error = await read(create);
    expect(error).toBeInstanceOf(SignReadError);
    expect((error as SignReadError).rawText).toBe("{ nope");
    expect(requests).toHaveLength(2);
  });

  test("never spends a second call on a bad door", async () => {
    const reading = { ...testReading(), doors: [{ label: "no point" }] };
    const { create, requests } = fakeGemini({ ...good, output_text: JSON.stringify(reading) });
    const result = await read(create);
    expect(result).toMatchObject({ calls: 1, sign: { warnings: [expect.any(String)] } });
    expect(requests).toHaveLength(1);
  });

  test("waits longer each time after a 429, and doesn't count the wait as response time", async () => {
    const busy = apiError(429, "rate_limit_exceeded");
    const { create } = fakeGemini(busy, busy, good);
    expect(await read(create)).toMatchObject({ calls: 3, ms: 1000 });
    expect(waits).toHaveLength(2);
    expect(waits[0]).toBeGreaterThanOrEqual(2000);
    expect(waits[1]).toBeGreaterThanOrEqual(4000);
  });

  // A busy answer counts toward the daily limit, which can be as low as 20.
  test("tries a busy model once more, then gives up on it", async () => {
    const busy = apiError(503, "service_unavailable");
    expect(await read(fakeGemini(busy, good).create)).toMatchObject({ calls: 2, ms: 1000 });
    const { create, requests } = fakeGemini(busy, busy, good);
    const error = await read(create);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as Error).message).toContain("busy");
    expect(requests).toHaveLength(2);
  });

  test("waits as long as Retry-After asks", async () => {
    const { create } = fakeGemini(apiError(429, "rate_limit_exceeded", { "retry-after": "21" }), good);
    await read(create);
    expect(waits).toEqual([21_000]);
  });

  test("treats a very long Retry-After as a limit instead of waiting", async () => {
    const { create, requests } = fakeGemini(apiError(429, "rate_limit_exceeded", { "retry-after": "3600" }), good);
    expect(await read(create)).toBeInstanceOf(ModelUnavailableError);
    expect(requests).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  test("stops at once on a daily limit", async () => {
    const { create, requests } = fakeGemini(apiError(429, "quota_exceeded"), good);
    expect(await read(create)).toBeInstanceOf(ModelUnavailableError);
    expect(requests).toHaveLength(1);
  });

  // What Gemini really sends. The code is the same one it uses for a short pause.
  test("recognises a daily limit by its wording, and passes the wording on", async () => {
    const message = "Rate limit exceeded for model test-model (limit: 20 requests per day on Free Tier). Please retry in 6h25m34s.";
    const real = Object.assign(apiError(429, "x"), { error: { error: { code: "too_many_requests", message } } });
    const { create, requests } = fakeGemini(real, good);
    const error = await read(create);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as Error).message).toContain("20 requests per day");
    expect(requests).toHaveLength(1);
  });

  test("recognises a daily limit when the error body is wrapped", async () => {
    const wrapped = Object.assign(apiError(429, "x"), { error: { error: { code: "quota_exceeded" } } });
    const { create, requests } = fakeGemini(wrapped, good);
    expect(await read(create)).toBeInstanceOf(ModelUnavailableError);
    expect(requests).toHaveLength(1);
  });

  // The SDK asks for the rest of a long answer by itself, and wraps any error it hits on the way.
  const interrupted = (cause: Error) => Object.assign(new Error("Continuation interrupted"), { cause });

  test("recognises a daily limit reached partway through a long answer", async () => {
    const { create, requests } = fakeGemini(interrupted(apiError(429, "quota_exceeded")), good);
    expect(await read(create)).toBeInstanceOf(ModelUnavailableError);
    expect(requests).toHaveLength(1);
  });

  test("tries again after a 503 partway through a long answer", async () => {
    const { create } = fakeGemini(interrupted(apiError(503, "service_unavailable")), good);
    expect(await read(create)).toMatchObject({ calls: 2 });
  });

  test("counts the extra requests a long answer took", async () => {
    const { create } = fakeGemini({ ...good, continuation_ids: ["a", "b", "c"] });
    expect(await read(create)).toMatchObject({ calls: 3 });
  });

  test("treats a 429 that outlasts every wait as a limit", async () => {
    const { create, requests } = fakeGemini(...Array(6).fill(apiError(429, "rate_limit_exceeded")));
    expect(await read(create)).toBeInstanceOf(ModelUnavailableError);
    expect(requests).toHaveLength(6);
  });

  test("doesn't retry other errors", async () => {
    const error = apiError(400, "invalid_request");
    const { create, requests } = fakeGemini(error, good);
    expect(await read(create)).toBe(error);
    expect(requests).toHaveLength(1);
  });
});

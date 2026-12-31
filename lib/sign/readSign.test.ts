import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QuotaExceededError, readSign, SignReadError, type CreateFn } from "./readSign";
import { testReading } from "./testFloor";

const photo = { data: Buffer.from("fake photo"), mimeType: "image/jpeg" };
const good = { status: "completed", output_text: JSON.stringify(testReading()) };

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

async function read(create: CreateFn) {
  const result = readSign(photo, "test-model", { create, sleep }).catch((error: unknown) => error);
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

  test.each([[429, "rate_limit_exceeded"], [503, "service_unavailable"]])(
    "waits longer each time after a %i, and doesn't count the wait as response time",
    async (status, code) => {
      const { create } = fakeGemini(apiError(status, code), apiError(status, code), good);
      expect(await read(create)).toMatchObject({ calls: 3, ms: 1000 });
      expect(waits).toHaveLength(2);
      expect(waits[0]).toBeGreaterThanOrEqual(2000);
      expect(waits[1]).toBeGreaterThanOrEqual(4000);
    },
  );

  test("waits as long as Retry-After asks", async () => {
    const { create } = fakeGemini(apiError(429, "rate_limit_exceeded", { "retry-after": "21" }), good);
    await read(create);
    expect(waits).toEqual([21_000]);
  });

  test("treats a very long Retry-After as a limit instead of waiting", async () => {
    const { create, requests } = fakeGemini(apiError(429, "rate_limit_exceeded", { "retry-after": "3600" }), good);
    expect(await read(create)).toBeInstanceOf(QuotaExceededError);
    expect(requests).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  test("stops at once on a daily limit", async () => {
    const { create, requests } = fakeGemini(apiError(429, "quota_exceeded"), good);
    expect(await read(create)).toBeInstanceOf(QuotaExceededError);
    expect(requests).toHaveLength(1);
  });

  test("recognises a daily limit when the error body is wrapped", async () => {
    const wrapped = Object.assign(apiError(429, "x"), { error: { error: { code: "quota_exceeded" } } });
    const { create, requests } = fakeGemini(wrapped, good);
    expect(await read(create)).toBeInstanceOf(QuotaExceededError);
    expect(requests).toHaveLength(1);
  });

  // The SDK asks for the rest of a long answer by itself, and wraps any error it hits on the way.
  const interrupted = (cause: Error) => Object.assign(new Error("Continuation interrupted"), { cause });

  test("recognises a daily limit reached partway through a long answer", async () => {
    const { create, requests } = fakeGemini(interrupted(apiError(429, "quota_exceeded")), good);
    expect(await read(create)).toBeInstanceOf(QuotaExceededError);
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
    expect(await read(create)).toBeInstanceOf(QuotaExceededError);
    expect(requests).toHaveLength(6);
  });

  test("passes on a 503 that outlasts every wait", async () => {
    const error = apiError(503, "service_unavailable");
    expect(await read(fakeGemini(...Array(6).fill(error)).create)).toBe(error);
  });

  test("doesn't retry other errors", async () => {
    const error = apiError(400, "invalid_request");
    const { create, requests } = fakeGemini(error, good);
    expect(await read(create)).toBe(error);
    expect(requests).toHaveLength(1);
  });
});

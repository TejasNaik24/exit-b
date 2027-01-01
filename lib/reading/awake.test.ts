import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { stayAwake } from "./awake";

// A phone locks after 30 seconds without a touch, and a reading takes longer.

let locks: { release: ReturnType<typeof vi.fn> }[];
let page: EventTarget & { visibilityState: string };
const settle = () => new Promise((resolve) => setTimeout(resolve));
const request = vi.fn(async () => {
  const lock = { release: vi.fn(async () => {}) };
  locks.push(lock);
  return lock;
});

beforeEach(() => {
  locks = [];
  request.mockClear();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", { wakeLock: { request } });
});
afterEach(() => vi.unstubAllGlobals());

test("keeps the screen on until the end", async () => {
  const ending = new AbortController();
  stayAwake(ending.signal);
  await settle();
  expect(request).toHaveBeenCalledWith("screen");
  expect(locks[0].release).not.toHaveBeenCalled();
  ending.abort();
  expect(locks[0].release).toHaveBeenCalledOnce();
});

test("asks again when someone comes back, because the browser takes it away", async () => {
  const ending = new AbortController();
  stayAwake(ending.signal);
  page.visibilityState = "hidden";
  page.dispatchEvent(new Event("visibilitychange"));
  expect(request).toHaveBeenCalledTimes(1);
  page.visibilityState = "visible";
  page.dispatchEvent(new Event("visibilitychange"));
  expect(request).toHaveBeenCalledTimes(2);
  ending.abort();
  page.dispatchEvent(new Event("visibilitychange"));
  expect(request).toHaveBeenCalledTimes(2);
});

test("lets go right away if it only gets it after the end", async () => {
  const ending = new AbortController();
  stayAwake(ending.signal);
  ending.abort();
  await settle();
  expect(locks[0].release).toHaveBeenCalledOnce();
});

test("does without it where the browser can't or won't", async () => {
  request.mockRejectedValueOnce(new Error("low battery"));
  stayAwake(new AbortController().signal);
  await settle();
  vi.stubGlobal("navigator", {});
  expect(() => stayAwake(new AbortController().signal)).not.toThrow();
});

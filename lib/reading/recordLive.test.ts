import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startFakeGemini, type Mode } from "../../scripts/fake-gemini";
import { reading } from "../sign/fixtures/readings";
import { SLOW_RHYTHM } from "./fixtures/google";
import { rhythmFrom, type Recorded } from "./rhythm";

// Runs the script as it will be run, but against the pretend Gemini and with the fake key. Both are set for every run
// here, and what is set wins over .env.local.

const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from("a photo nobody may see".repeat(2000))]);
const YES = "--yes-one-real-reading";

vi.setConfig({ testTimeout: 30_000 }); // Each run starts a program, and a build may be running next to it.

let gemini: Awaited<ReturnType<typeof startFakeGemini>>;
let asked: string[];
let folder: string;
beforeEach(async () => {
  asked = [];
  folder = mkdtempSync(join(tmpdir(), "record-live-"));
  writeFileSync(join(folder, "photo.jpg"), photo);
  gemini = await startFakeGemini({ port: 0, rhythm: SLOW_RHYTHM, log: (line) => asked.push(line) });
});
afterEach(async () => {
  await gemini.stop();
  rmSync(folder, { recursive: true });
});

/** `seconds` is how long Gemini takes. `stopAfter` presses Ctrl+C that many ms after it was asked. */
async function record(mode: Mode, args: string[] = [], { seconds = 0.2, stopAfter }: { seconds?: number; stopAfter?: number } = {}) {
  await fetch(`${gemini.url}/set?seconds=${seconds}&mode=${mode}`);
  const out = join(folder, "live.json");
  const command = ["node_modules/tsx/dist/cli.mjs", "scripts/record-live.ts", "--photo", join(folder, "photo.jpg"), "--out", out];
  const env = { ...process.env, GOOGLE_GEMINI_BASE_URL: gemini.url, GEMINI_API_KEY: "fake" };
  return new Promise<{ code: number; text: string; out: string }>((resolve) => {
    const script = execFile(process.execPath, [...command, ...args], { env }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr, out }),
    );
    if (stopAfter !== undefined) {
      const before = asked.length;
      void vi.waitFor(() => expect(asked.length).toBeGreaterThan(before), 20_000).then(() => setTimeout(() => script.kill("SIGINT"), stopAfter));
    }
  });
}

describe("record-live", () => {
  test("does nothing without the flag", async () => {
    const { code, text, out } = await record("ok");
    expect(code).toBe(1);
    expect(text).toContain(YES);
    expect(asked).toEqual([]);
    expect(existsSync(out)).toBe(false);
  });

  test("writes down one reading and answers the three questions", async () => {
    const { code, text, out } = await record("ok", [YES]);
    expect(text).toContain(gemini.url); // It says whom it asks.
    expect(text).toMatch(/Did the JSON come in pieces\? Yes, \d+ over/);
    expect(text).toMatch(/Did headings come\? Yes, 6:/);
    expect(text).toMatch(/When did it start\? First thought after \d\.\d s, first text after \d\.\d s/);
    expect(code).toBe(0);
    expect(asked).toHaveLength(1);

    const file = readFileSync(out, "utf8");
    const recording = JSON.parse(file) as Recorded[];
    expect(file.trim().split("\n")).toHaveLength(recording.length + 2); // one event per line
    expect(rhythmFrom(recording).text.at(-1)![1]).toBe(1);
    expect(rhythmFrom(recording).thoughts).toHaveLength(6);
    for (const secret of [photo.toString("base64").slice(0, 30), "v1_pretend", '"pretend"']) expect(file + text).not.toContain(secret);
    expect(file).not.toMatch(/[A-Za-z0-9+/=_-]{100,}/);
    expect(file).toContain(reading("second/01").reading.nodes[0].id);
  });

  test("never asks twice, even if the answer is unusable", async () => {
    const { code, text } = await record("unusable_once", [YES]);
    expect(code).toBe(1);
    expect(text).toContain("unusable");
    expect(asked).toHaveLength(1);
  });

  test("shows only our code when Google refuses", async () => {
    const { code, text } = await record("daily_limit", [YES]);
    expect(code).toBe(1);
    expect(text).toContain("daily_limit");
    for (const word of ["Rate limit", "Free Tier", photo.toString("base64").slice(0, 30), "    at "]) expect(text).not.toContain(word);
    expect(readdirSync(folder)).toEqual(["photo.jpg"]);
  });

  test("keeps what came before it broke off, under another name", async () => {
    const { code, text, out } = await record("cut", [YES]);
    expect(code).toBe(1);
    expect(text).toContain("no_connection");
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(folder).sort()).toEqual(["live.failed.json", "photo.jpg"]);
  });

  test("Ctrl+C keeps what came so far", async () => {
    const { code, text, out } = await record("ok", [YES], { seconds: 20, stopAfter: 1500 });
    expect(code).toBe(1);
    expect(text).toContain("cancelled");
    expect(existsSync(out)).toBe(false);
    const kept = JSON.parse(readFileSync(join(folder, "live.failed.json"), "utf8")) as Recorded[];
    expect(kept.length).toBeGreaterThan(2);
    await vi.waitFor(() => expect(asked[1]).toContain("the app hung up"));
  });

  test("never writes over a recording that broke off", async () => {
    const first = await record("cut", [YES]);
    const failed = join(folder, "live.failed.json");
    const before = readFileSync(failed, "utf8");
    const second = await record("ok", [YES]);
    expect([first.code, second.code]).toEqual([1, 1]);
    expect(second.text).toContain("live.failed.json");
    expect(readFileSync(failed, "utf8")).toBe(before);
    expect(asked).toHaveLength(1);
  });

  test("checks the files before it asks", async () => {
    writeFileSync(join(folder, "live.json"), "[]");
    const there = await record("ok", [YES]);
    expect(there.code).toBe(1);
    expect(there.text).toContain("live.json");
    expect(readFileSync(there.out, "utf8")).toBe("[]");

    rmSync(there.out);
    writeFileSync(join(folder, "photo.jpg"), "not a photo");
    const text = await record("ok", [YES]);
    expect(text.code).toBe(1);
    expect(text.text).toContain("JPEG");
    expect(asked).toEqual([]);
  });
});

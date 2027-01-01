import { beforeEach, describe, expect, test, vi } from "vitest";
import { SAMPLE_INPUTS } from "../floor/testing";
import { createMemory } from "./memory";

const { sign } = SAMPLE_INPUTS[0];
const PHOTO = new Blob(["a photo"]);

class PretendStorage {
  kept = new Map<string, string>();
  getItem = (key: string) => this.kept.get(key) ?? null;
  setItem = (key: string, value: string) => void this.kept.set(key, value);
}
let storage: PretendStorage;
beforeEach(() => {
  storage = new PretendStorage();
});

describe("remembering readings", () => {
  test("knows a photo again, also after a reload", async () => {
    const key = await createMemory(storage).keyOf(PHOTO);
    createMemory(storage).keep(key, sign);
    expect(createMemory(storage).find(await createMemory(storage).keyOf(new Blob(["a photo"])))).toEqual(sign);
    expect(createMemory(storage).find(await createMemory(storage).keyOf(new Blob(["another"])))).toBe(null);
  });

  test("never keeps anything of the photo", async () => {
    const memory = createMemory(storage);
    memory.keep(await memory.keyOf(PHOTO), sign);
    const everything = JSON.stringify([...storage.kept]);
    expect(everything).not.toContain("a photo");
    expect(everything).not.toContain(Buffer.from("a photo").toString("base64"));
  });

  test("keeps only the last twenty", () => {
    const memory = createMemory(storage);
    for (let i = 0; i < 25; i++) memory.keep(`key ${i}`, sign);
    expect([4, 5, 24].map((i) => memory.find(`key ${i}`) !== null)).toEqual([false, true, true]);
  });

  test("a photo that's read again gets its new reading, and counts as new", () => {
    const memory = createMemory(storage);
    for (let i = 0; i < 20; i++) memory.keep(`key ${i}`, sign);
    memory.keep("key 0", { ...sign, floorLabel: "9" });
    memory.keep("key 20", sign);
    expect(memory.find("key 0")?.floorLabel).toBe("9");
    expect(memory.find("key 1")).toBe(null);
  });

  test("works without it all: no storage, a full one, a broken one, no safe connection", async () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("full"); } };
    const shut = { getItem: () => { throw new Error("not allowed"); }, setItem: () => { throw new Error("not allowed"); } };
    for (const each of [full, shut]) {
      const memory = createMemory(each);
      memory.keep("key", sign);
      expect(memory.find("key")).toBe(null);
    }
    storage.getItem = () => "{broken";
    expect(createMemory(storage).find("key")).toBe(null);
    storage.getItem = () => "7";
    expect(createMemory(storage).find("key")).toBe(null);

    vi.stubGlobal("crypto", {}); // Like on an address without https.
    const memory = createMemory(storage);
    const key = await memory.keyOf(PHOTO);
    vi.unstubAllGlobals();
    expect(key).toBe(null);
    memory.keep(key, sign);
    expect(memory.find(key)).toBe(null);
  });
});

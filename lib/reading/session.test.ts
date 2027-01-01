import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SAMPLE_INPUTS } from "../floor/testing";
import { PhotoError, type TakenPhoto } from "../photo/take";
import { SAVED } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import type { ReadEvent } from "./events";
import { createSession, isAsking, type Session, type Tools } from "./session";

const [hotel, apartments] = SAMPLE_INPUTS;
const FILE = new File(["a photo"], "map.jpg");
const OTHER = new File(["another photo"], "map-2.jpg");
const TAKEN: TakenPhoto = { send: new Blob(["big"]), show: new Blob(["small"]), size: hotel.size };
const IMAGE = { width: 1600, height: 900 } as ImageBitmap;

/** Gemini, as far as the browser can tell. Each reading waits for what the test says next. */
class PretendGemini {
  readings: { photo: Blob; signal: AbortSignal; say(...events: ReadEvent[]): Promise<void> }[] = [];
  ask = (photo: Blob, signal: AbortSignal): AsyncGenerator<ReadEvent> => {
    const waiting: ReadEvent[] = [];
    let wake = () => {};
    signal.addEventListener("abort", () => wake());
    this.readings.push({
      photo,
      signal,
      async say(...events) {
        waiting.push(...events);
        wake();
        await vi.advanceTimersByTimeAsync(0);
      },
    });
    return (async function* () {
      while (!signal.aborted) {
        const event = waiting.shift();
        if (event) yield event;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    })();
  };
  get last() {
    return this.readings.at(-1)!;
  }
}

let gemini: PretendGemini;
let tools: { [Name in keyof Tools]: Tools[Name] & ReturnType<typeof vi.fn> };
let session: Session;
let kept: Map<string | null, Sign>;
let isAwake: boolean;
const pageHides = () => dispatchEvent(new Event("pagehide"));
const map = () => session.state().map!;
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  const page = new EventTarget();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("dispatchEvent", page.dispatchEvent.bind(page));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
  gemini = new PretendGemini();
  kept = new Map();
  isAwake = false;
  tools = {
    takePhoto: vi.fn(async () => TAKEN),
    imageOf: vi.fn(async () => IMAGE),
    canReadLive: vi.fn(async () => true),
    ask: vi.fn(gemini.ask),
    traceLines: vi.fn(async () => [{ a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }]),
    readPhoto: vi.fn(async () => hotel.picture!),
    loadSample: vi.fn(async () => ({ sign: hotel.sign, picture: hotel.picture!, file: new Blob(["sample photo"]) })),
    keyOf: vi.fn(async (photo: Blob) => await photo.text()),
    find: vi.fn((key: string | null) => kept.get(key) ?? null),
    keep: vi.fn((key: string | null, sign: Sign) => void kept.set(key, sign)),
    stayAwake: vi.fn((signal: AbortSignal) => {
      isAwake = true;
      signal.addEventListener("abort", () => (isAwake = false));
    }),
  };
  session = createSession(tools);
});
afterEach(() => {
  session.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a new photo", () => {
  test("goes from the file to the finished floor", async () => {
    session.openPhoto(FILE);
    expect(session.state()).toMatchObject({ map: null, isTaking: true });
    await settle();
    expect(session.state().isTaking).toBe(false);
    expect(map()).toMatchObject({ by: "live", sample: null, stage: "reading", photo: { src: "blob:photo", size: hotel.size }, floor: null });
    expect(map().reading.step).toBe("sending");
    expect(gemini.last.photo).toBe(TAKEN.send);
    expect(map().lines).toHaveLength(1); // Something to watch.

    await gemini.last.say({ type: "start" });
    expect(map().reading.step).toBe("thinking");
    await settle(20_000);
    await gemini.last.say({ type: "value", key: "youAreHere", value: [500, 500] });
    expect(map().reading.parts).toMatchObject([{ kind: "you", at: 20_000 }]);

    await gemini.last.say({ type: "done", sign: hotel.sign });
    expect(map().floor).toMatchObject({ image: IMAGE, light: hotel.picture!.light });
    expect(map().floor!.plan.ways.a!.text).toMatch(/^Go left/);
    expect(map().stage).toBe("reading"); // Everything gets drawn first.
    await settle(3500);
    expect(map().stage).toBe("building");
    session.built();
    expect(map().stage).toBe("floor");
  });

  test("isn't sent where live reading isn't allowed", async () => {
    tools.canReadLive.mockResolvedValue(false);
    session.openPhoto(FILE);
    await settle();
    expect(map().reading).toMatchObject({ step: "error", error: { code: "region" } });
    expect(gemini.readings).toEqual([]);
  });

  test("says what's wrong with a file, and the floor before it stays", async () => {
    session.openSample("hotel");
    await settle(9000);
    const before = map();
    tools.takePhoto.mockRejectedValueOnce(new PhotoError("heic"));
    session.openPhoto(FILE);
    await settle();
    expect(session.state()).toEqual({ map: before, isTaking: false, problem: "heic" });
    session.openPhoto(OTHER);
    expect(session.state().problem).toBe(null);
  });

  test("something unexpected is a photo that can't be opened", async () => {
    tools.imageOf.mockRejectedValueOnce(new Error("no memory left"));
    session.openPhoto(FILE);
    await settle();
    expect(session.state()).toEqual({ map: null, isTaking: false, problem: "cant_open" });
  });

  test("tells the page whether it could be opened, so the address can follow", async () => {
    tools.takePhoto.mockRejectedValueOnce(new PhotoError("too_small"));
    const answers = [session.openPhoto(FILE)];
    await settle();
    answers.push(session.openPhoto(FILE));
    await settle();
    answers.push(session.openPhoto(OTHER)); // Gemini is busy with the one before.
    expect(await Promise.all(answers)).toEqual([false, true, false]);
  });

  test("shows a problem with something dropped, until it's taken away", () => {
    session.setProblem("only_a_link");
    expect(session.state()).toEqual({ map: null, isTaking: false, problem: "only_a_link" });
    session.setProblem(null);
    expect(session.state().problem).toBe(null);
  });

  test("the last of two quick ones counts", async () => {
    let finishFirst: (taken: TakenPhoto) => void = () => {};
    tools.takePhoto.mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)));
    session.openPhoto(FILE);
    session.openPhoto(OTHER);
    await settle();
    finishFirst({ ...TAKEN, send: new Blob(["the first"]) });
    await settle();
    expect(gemini.readings.map(({ photo }) => photo)).toEqual([TAKEN.send]);
    expect(map().id).toBe(1);
  });
});

describe("only one live reading at a time", () => {
  test("nothing else starts while Gemini is being asked", async () => {
    session.openPhoto(FILE);
    await settle();
    const { id } = map();
    expect(isAsking(session.state())).toBe(true);
    session.openPhoto(OTHER);
    session.openSample("office");
    session.openSample("office", true);
    session.again();
    await settle(5000);
    expect(gemini.readings).toHaveLength(1);
    expect(gemini.last.signal.aborted).toBe(false);
    expect(map().id).toBe(id);
  });

  test("says why, until the reading is over", async () => {
    session.openPhoto(FILE);
    await settle();
    session.again();
    expect(session.state().problem).toBe(null);
    for (const tryAnother of [() => session.openPhoto(OTHER), () => session.openSample("office")]) {
      tryAnother();
      expect(session.state().problem).toBe("still_reading");
      session.setProblem(null);
    }
    session.openSample("office");
    await gemini.last.say({ type: "done", sign: hotel.sign });
    expect(session.state().problem).toBe(null);
  });

  test("another problem isn't taken away by the end of the reading", async () => {
    session.openPhoto(FILE);
    await settle();
    session.setProblem("only_a_link");
    await gemini.last.say({ type: "done", sign: hotel.sign });
    expect(session.state().problem).toBe("only_a_link");
  });

  test("afterwards it can", async () => {
    session.openPhoto(FILE);
    await settle();
    await gemini.last.say({ type: "done", sign: hotel.sign });
    expect(isAsking(session.state())).toBe(false);
    session.openPhoto(OTHER);
    await settle();
    expect(gemini.readings).toHaveLength(2);
  });
});

describe("the same photo again", () => {
  test("costs no second reading", async () => {
    session.openPhoto(FILE);
    await settle();
    await gemini.last.say({ type: "done", sign: hotel.sign });
    session.openPhoto(FILE);
    await settle();
    expect(map()).toMatchObject({ by: "known", stage: "reading" });
    expect(tools.stayAwake).toHaveBeenCalledOnce();
    await settle(7000);
    expect(map().stage).toBe("building");
    expect(map().floor!.plan.ways.a!.text).toMatch(/^Go left/);
    expect(gemini.readings).toHaveLength(1);
  });

  test("unless someone wants it to be", async () => {
    kept.set("a photo", hotel.sign);
    session.openPhoto(FILE);
    await settle(7000);
    session.again();
    await settle();
    expect(map()).toMatchObject({ by: "live", stage: "reading", floor: null });
    await gemini.last.say({ type: "done", sign: { ...hotel.sign, floorLabel: "9" } });
    expect(kept.get("a photo")!.floorLabel).toBe("9");
  });
});

describe("a sample", () => {
  test("shows its photo at once and is done in a few seconds, without Gemini", async () => {
    session.openSample("hotel");
    expect(map()).toMatchObject({ by: "saved", sample: { id: "hotel" }, stage: "reading", photo: { src: "/samples/hotel/photo.jpg" } });
    await settle(3200);
    expect(map().stage).toBe("building");
    expect(gemini.readings).toEqual([]);
    expect(tools.readPhoto).not.toHaveBeenCalled(); // It comes with what our own code found.
    expect(tools.stayAwake).not.toHaveBeenCalled();
    expect(tools.keep).not.toHaveBeenCalled();
  });

  test("a click skips to the finished floor", async () => {
    session.openSample("hotel");
    session.skip(); // It isn't even there yet.
    await settle();
    expect(map().stage).toBe("floor");

    session.openSample("hotel");
    await settle(500);
    session.skip();
    expect(map().stage).toBe("floor");
    await settle(5000);
    expect(map().stage).toBe("floor"); // It doesn't start to build after all.

    session.openSample("hotel");
    await settle(3200);
    expect(map().stage).toBe("building"); // Skipping counts only once.
    session.skip();
    expect(map().stage).toBe("floor");
  });

  test("clicks during a live reading skip nothing, not even later", async () => {
    session.openPhoto(FILE);
    await settle();
    session.skip();
    await gemini.last.say({ type: "done", sign: hotel.sign });
    expect(map().stage).toBe("reading");
    await settle(3500);
    expect(map().stage).toBe("building");
  });

  test("can be read live, and then that reading counts", async () => {
    session.openSample("hotel", true);
    await settle();
    expect(map()).toMatchObject({ by: "live", sample: { id: "hotel" } });
    expect(await gemini.last.photo.text()).toBe("sample photo");
    await gemini.last.say({ type: "done", sign: { ...hotel.sign, floorLabel: "3" } });
    expect(tools.readPhoto).toHaveBeenCalledOnce();
    expect(map().floor!.plan.sign.floorLabel).toBe("3");
  });

  test("read live once more, it asks Gemini once more. That's what the button says", async () => {
    session.openSample("hotel", true);
    await settle();
    await gemini.last.say({ type: "done", sign: hotel.sign });
    await settle(4000);
    session.openSample("hotel", true);
    await settle();
    expect(map()).toMatchObject({ by: "live", stage: "reading" });
    expect(gemini.readings).toHaveLength(2);
  });

  test("another one replaces it at once", async () => {
    session.openSample("hotel");
    await settle(1000);
    const { id } = map();
    session.openSample("apartments");
    tools.loadSample.mockResolvedValue({ sign: apartments.sign, picture: apartments.picture!, file: new Blob() });
    expect(map()).toMatchObject({ sample: { id: "apartments" }, reading: { parts: [] } });
    expect(map().id).not.toBe(id);
  });

  test("without a connection it says so, and can be tried again", async () => {
    tools.loadSample.mockRejectedValueOnce(new Error("offline"));
    session.openSample("hotel");
    await settle();
    expect(map().reading.error).toEqual({ code: "no_connection", resetsAt: undefined });
    session.again();
    await settle(3200);
    expect(map()).toMatchObject({ by: "saved", stage: "building" });
  });
});

describe("when something goes wrong", () => {
  test("the same photo can be tried again", async () => {
    session.openPhoto(FILE);
    await settle();
    await gemini.last.say({ type: "start" }, { type: "error", code: "busy" });
    expect(map().reading.error?.code).toBe("busy");
    expect(isAsking(session.state())).toBe(false);
    await settle(1000);
    session.again();
    await settle();
    expect(map().reading).toMatchObject({ step: "sending", error: null });
    expect(tools.takePhoto).toHaveBeenCalledOnce();
    await settle(3000);
    await gemini.last.say({ type: "value", key: "youAreHere", value: [500, 500] });
    expect(map().reading.parts[0].at).toBe(3000); // Time starts again, too.
  });

  test("a reading our own code can't use is an error, not a page that hangs", async () => {
    session.openPhoto(FILE);
    await settle();
    await gemini.last.say({ type: "done", sign: { isEvacuationMap: true } as Sign });
    await settle(4000);
    expect(map().reading).toMatchObject({ step: "error", error: { code: "unusable" } });
    expect(kept.size).toBe(0);
  });

  test("a map without a way out is no error", async () => {
    session.openPhoto(FILE);
    await settle();
    await gemini.last.say({ type: "done", sign: { ...hotel.sign, edges: [] } });
    await settle(4000);
    expect(map().stage).toBe("building");
    expect(map().floor!.plan.ways.a).toBe(null);
  });
});

describe("leaving", () => {
  test("Cancel stops Gemini at once, and nothing comes later", async () => {
    session.openPhoto(FILE);
    await settle();
    expect(isAwake).toBe(true);
    const { signal, say } = gemini.last;
    session.close();
    expect(signal.aborted).toBe(true);
    expect(isAwake).toBe(false);
    expect(session.state()).toEqual({ map: null, isTaking: false, problem: null });
    await say({ type: "done", sign: hotel.sign });
    await settle(9000);
    expect(session.state().map).toBe(null);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo");
  });

  test("another photo can be cancelled while it's being prepared, and the map before it stays", async () => {
    session.openSample("hotel");
    await settle(3200);
    const before = map();
    let finish: (photo: TakenPhoto) => void = () => {};
    tools.takePhoto.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const opening = session.openPhoto(FILE);
    expect(session.state()).toMatchObject({ isTaking: true, map: { id: before.id } });
    session.cancelPhoto();
    expect(session.state()).toEqual({ map: before, isTaking: false, problem: null });
    finish(TAKEN);
    expect(await opening).toBe(false);
    await settle(100);
    expect(map().id).toBe(before.id);
    expect(gemini.readings).toEqual([]);
  });

  test("Cancel also works while the photo is being prepared", async () => {
    session.openPhoto(FILE);
    session.close();
    await settle(1000);
    expect(session.state()).toEqual({ map: null, isTaking: false, problem: null });
    expect(gemini.readings).toEqual([]);
  });

  test("closing the page stops Gemini, and if someone comes back they can try again", async () => {
    session.openPhoto(FILE);
    await settle();
    pageHides();
    expect(gemini.last.signal.aborted).toBe(true);
    expect(map().reading.error?.code).toBe("no_connection");
    session.again();
    await settle();
    expect(gemini.readings).toHaveLength(2);
  });

  test("a finished floor stays when the page is put away", async () => {
    session.openPhoto(FILE);
    await settle();
    await gemini.last.say({ type: "done", sign: hotel.sign });
    expect(isAwake).toBe(false); // The phone may lock again.
    await settle(4000);
    pageHides();
    expect(map()).toMatchObject({ stage: "building", reading: { error: null } });
  });
});

test("on a map without a dot, people say where they stand", async () => {
  const noDot = SAVED.find(({ sign }) => sign.youAreHere === null && sign.edges.length > 3)!;
  tools.takePhoto.mockResolvedValue({ ...TAKEN, size: noDot.size });
  tools.readPhoto.mockResolvedValue({ light: hotel.picture!.light, straight: null, walls: null, halfWidth: null, outline: null });
  session.openPhoto(FILE);
  await settle();
  await gemini.last.say({ type: "done", sign: noDot.sign });
  await settle(4000);
  const { floor } = map().floor!.plan;
  expect(floor.start).toBe(null);
  const { a, b } = floor.hallways[0];
  session.standAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  expect(map().floor!.plan.floor.start!.x).toBeCloseTo((a.x + b.x) / 2, 0);
  expect(map().floor!.plan.ways.a).not.toBe(null);
  expect(kept.get("a photo")!.youAreHere).toBe(null); // Next time they may stand somewhere else.

  session.standAt(null); // It was the wrong place.
  expect(map().floor!.plan.floor.start).toBe(null);
  expect(map().floor!.plan.ways.a).toBe(null);
});

test("tells everyone who listens, until they stop", async () => {
  const listener = vi.fn();
  const stop = session.subscribe(listener);
  const before = session.state();
  expect(session.state()).toBe(before);
  session.openSample("hotel");
  expect(listener).toHaveBeenCalled();
  expect(session.state()).not.toBe(before);
  stop();
  listener.mockClear();
  await settle(500);
  expect(listener).not.toHaveBeenCalled();
});

import { move } from "../floor/straighten";
import type { PaperLight, Picture, Size, Wall, XY } from "../floor/types";
import { type Plan, planOf } from "../motion/ways";
import { readPhotoInWorker, traceLinesInWorker } from "../photo/readInWorker";
import { PhotoError, type PhotoProblem, takePhoto, type TakenPhoto } from "../photo/take";
import { findSample, loadPhoto, loadPicture, loadReading, type Sample, type SampleId } from "../samples";
import type { Sign } from "../sign/schema";
import { stayAwake } from "./awake";
import type { ReadErrorCode, ReadEvent } from "./events";
import { drawnBy, nothingYet, type Reading, take } from "./found";
import { createMemory, type Memory } from "./memory";
import { replay, wait } from "./replay";
import { canReadLive, requestReading } from "./request";

// The one map that is open, from the photo to the floor. It lives outside of the pages, so a reading goes on while
// someone looks at another page. It knows nothing about how things look.

export type OpenMap = {
  /** New for every map, so nothing of the last one stays. */
  id: number;
  /** null for someone's own photo. */
  sample: Sample | null;
  /** live: Gemini reads it now. saved: the reading that comes with a sample. known: this browser has seen the same photo before. */
  by: "live" | "saved" | "known";
  stage: "reading" | "building" | "floor";
  photo: { src: string; size: Size };
  /** What has been found so far. Errors are in here, too. */
  reading: Reading;
  /** performance.now() when it was opened. */
  began: number;
  /** The printed lines that our own code found, long ones first. Something to watch while Gemini thinks. */
  lines: Wall[];
  /** There once the floor can be built. */
  floor: { plan: Plan; image: ImageBitmap; light: PaperLight; sign: Sign; picture: Picture } | null;
};

export type SessionState = {
  map: OpenMap | null;
  /** A photo is being prepared. That takes a moment on a phone. */
  isTaking: boolean;
  /** Why the last photo or sample didn't open. The map before it stays. */
  problem: Problem | null;
};

/** still_reading: there's never more than one live reading at a time. */
export type Problem = PhotoProblem | "still_reading";

export type Session = {
  state(): SessionState;
  subscribe(listener: () => void): () => void;
  /** While Gemini reads a map, no other one can be opened. Then, or if there's something wrong with the photo, it says false and sets `problem`. */
  openPhoto(file: Blob): Promise<boolean>;
  /** While a photo is being prepared. The map before it stays. */
  cancelPhoto(): void;
  openSample(id: SampleId, isLive?: boolean): void;
  /** For something dropped that isn't a photo, and to take the message away. */
  setProblem(problem: Problem | null): void;
  /** After an error, or to have a known photo read again. */
  again(): void;
  /** Straight to the finished floor. Not while Gemini reads. */
  skip(): void;
  /** The floor stands. */
  built(): void;
  /** For a map without a dot. `place` is on the floor. null: it was the wrong one. */
  standAt(place: XY | null): void;
  /** Cancels whatever is going on. */
  close(): void;
};

/** Everything it needs from the browser. */
export type Tools = Memory & {
  takePhoto(file: Blob, signal: AbortSignal): Promise<TakenPhoto>;
  imageOf(photo: Blob): Promise<ImageBitmap>;
  canReadLive(signal: AbortSignal): Promise<boolean>;
  ask(photo: Blob, signal: AbortSignal): AsyncGenerator<ReadEvent>;
  traceLines(image: ImageBitmap, options: { signal: AbortSignal }): Promise<Wall[]>;
  readPhoto(image: ImageBitmap, sign: Sign, options: { signal: AbortSignal }): Promise<Picture>;
  loadSample(id: SampleId, signal: AbortSignal): Promise<{ sign: Sign; picture: Picture; file: Blob }>;
  stayAwake(signal: AbortSignal): void;
};

type Photo = OpenMap["photo"] & { sample: Sample | null; image: ImageBitmap; send: Blob; key: string | null };

const QUICK_READING = 2.2; // Seconds. With building (2.5) and the wave (1.5) it's about 6.
const LAST_LOOK = 450; // ms to see everything on the photo before it starts to move.
const NOTHING: SessionState = { map: null, isTaking: false, problem: null };

const browser = (): Tools => ({
  ...createMemory(),
  takePhoto,
  imageOf: (photo) => createImageBitmap(photo),
  canReadLive,
  ask: requestReading,
  traceLines: traceLinesInWorker,
  readPhoto: readPhotoInWorker,
  async loadSample(id, signal) {
    const [sign, picture, file] = await Promise.all([loadReading(id, signal), loadPicture(id, signal), loadPhoto(id, signal)]);
    return { sign, picture, file };
  },
  stayAwake,
});

/** Gemini is reading right now. */
export const isAsking = ({ map }: SessionState) =>
  map !== null && map.by === "live" && map.stage === "reading" && map.reading.step !== "done" && map.reading.step !== "error";

export function createSession(tools: Tools = browser()): Session {
  let state = NOTHING;
  let count = 0;
  let taking = new AbortController();
  let open = new AbortController();
  let isSkipped = false;
  /** What is needed to have it read again. */
  let last: Photo | null = null;
  const listeners = new Set<() => void>();

  const set = (next: SessionState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const change = (part: Partial<OpenMap>) => {
    if (state.map) set({ ...state, map: { ...state.map, ...part } });
  };
  const hear = (event: ReadEvent) => change({ reading: take(state.map!.reading, event, performance.now() - state.map!.began) });
  const fail = (code: ReadErrorCode) => hear({ type: "error", code });

  const setProblem = (problem: Problem | null) => set({ ...state, problem });
  /** True while nothing else can be opened. */
  const refuses = () => {
    if (isAsking(state)) setProblem("still_reading");
    return isAsking(state);
  };

  /** Ends everything about the map before. The signal lasts as long as the new one is open. */
  function show(by: OpenMap["by"], photo: OpenMap["photo"], sample: Sample | null): AbortSignal {
    taking.abort();
    open.abort();
    open = new AbortController();
    isSkipped = false;
    const { src, size } = photo;
    set({ ...NOTHING, map: { id: ++count, sample, by, stage: "reading", photo: { src, size }, reading: nothingYet, began: performance.now(), lines: [], floor: null } });
    return open.signal;
  }
  const hold = (photo: Photo | null) => {
    if (last && !last.sample && last.src !== photo?.src) URL.revokeObjectURL(last.src);
    last = photo;
  };

  /** Opens a photo: as this browser remembers it, or live. */
  async function read(photo: Photo, isAgain: boolean) {
    hold(photo);
    const known = isAgain ? null : tools.find(photo.key);
    const signal = show(known ? "known" : "live", photo, photo.sample);
    if (known) return play(known, photo, null, signal);
    const sign = await ask(photo, signal);
    if (sign) await raise(sign, photo, null, signal);
  }

  /** A reading that's there already, with the events of a live one. */
  async function play(sign: Sign, photo: Photo, picture: Picture | null, signal: AbortSignal) {
    const played = follow(replay(sign, QUICK_READING, { signal, thinking: false }), signal);
    await raise(sign, photo, picture, signal, played);
  }

  async function follow(events: AsyncGenerator<ReadEvent>, signal: AbortSignal): Promise<Sign | null> {
    for await (const event of events) {
      if (signal.aborted) return null;
      hear(event);
      if (event.type === "done") return event.sign;
    }
    return null;
  }

  /** One live reading. null if there's an error, or if it was cancelled. */
  async function ask(photo: Photo, signal: AbortSignal): Promise<Sign | null> {
    const asking = new AbortController(); // Ends with the reading, and not with the map.
    const stop = () => asking.abort();
    signal.addEventListener("abort", stop, { signal: asking.signal });
    addEventListener("pagehide", () => {
      stop();
      fail("no_connection"); // For someone who comes back.
    }, { signal: asking.signal });
    tools.stayAwake(asking.signal);
    tools.traceLines(photo.image, { signal: asking.signal }).then((lines) => asking.signal.aborted || change({ lines }), () => {});
    try {
      const isAllowed = await tools.canReadLive(asking.signal);
      if (asking.signal.aborted) return null;
      if (isAllowed) return await follow(tools.ask(photo.send, asking.signal), asking.signal);
      fail("region"); // Before the photo goes anywhere.
      return null;
    } finally {
      stop();
      if (state.problem === "still_reading") setProblem(null);
    }
  }

  /** Gets the floor ready. It starts to rise once everything is drawn on the photo. */
  async function raise(sign: Sign, photo: Photo, saved: Picture | null, signal: AbortSignal, played?: Promise<unknown>) {
    try {
      const picture = saved ?? (await tools.readPhoto(photo.image, sign, { signal }));
      if (signal.aborted) return;
      const plan = planOf({ sign, size: photo.size, picture });
      change({ floor: { plan, image: photo.image, light: picture.light, sign, picture }, ...(isSkipped && { stage: "floor" }) });
      if (state.map?.by === "live") tools.keep(photo.key, sign);
    } catch {
      if (!signal.aborted) fail("unusable");
      return;
    }
    await played;
    if (signal.aborted) return;
    const { began, reading } = state.map!;
    await wait(began + drawnBy(reading) + LAST_LOOK - performance.now(), signal);
    if (!signal.aborted && state.map!.stage === "reading") change({ stage: "building" });
  }

  const openSample = async (id: SampleId, isLive: boolean) => {
    const sample = findSample(id)!;
    const { src, width, height } = sample.photo;
    hold(null);
    const signal = show(isLive ? "live" : "saved", { src, size: { width, height } }, sample);
    try {
      const { sign, picture, file } = await tools.loadSample(id, signal);
      const [image, key] = await Promise.all([tools.imageOf(file), isLive ? tools.keyOf(file) : null]);
      if (signal.aborted) return;
      const photo = { ...state.map!.photo, sample, image, send: file, key };
      void (isLive ? read(photo, true) : play(sign, photo, picture, signal)); // Live means live, even if this browser knows the photo.
    } catch {
      if (!signal.aborted) fail("no_connection");
    }
  };

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async openPhoto(file) {
      if (refuses()) return false;
      taking.abort();
      taking = new AbortController();
      const { signal } = taking;
      set({ ...state, isTaking: true, problem: null });
      try {
        const [{ send, show, size }, key] = await Promise.all([tools.takePhoto(file, signal), tools.keyOf(file)]);
        const image = await tools.imageOf(show);
        if (signal.aborted) return false;
        void read({ src: URL.createObjectURL(show), size, sample: null, image, send, key }, false);
        return true;
      } catch (error) {
        if (!signal.aborted) set({ ...state, isTaking: false, problem: error instanceof PhotoError ? error.code : "cant_open" });
        return false;
      }
    },
    cancelPhoto() {
      taking.abort();
      set({ ...state, isTaking: false });
    },
    openSample(id, isLive = false) {
      if (!refuses()) void openSample(id, isLive);
    },
    setProblem,
    again() {
      if (!state.map || isAsking(state)) return;
      const { sample, by } = state.map;
      if (last) void read(last, true);
      else if (sample) void openSample(sample.id, by === "live");
    },
    skip() {
      if (!state.map || (state.map.by === "live" && state.map.stage === "reading")) return;
      isSkipped = true;
      if (state.map.floor) change({ stage: "floor" });
    },
    built() {
      if (state.map?.stage === "building") change({ stage: "floor" });
    },
    standAt(place) {
      const floor = state.map?.floor;
      if (!floor) return;
      const { sign, picture, plan: { size, floor: { straight } } } = floor;
      const inPhoto = place && move(straight.toPhoto, place);
      const youAreHere: Sign["youAreHere"] = inPhoto && [Math.round((inPhoto.y / size.height) * 1000), Math.round((inPhoto.x / size.width) * 1000)];
      change({ floor: { ...floor, plan: planOf({ sign: { ...sign, youAreHere, insideRoom: null }, size, picture }) } });
    },
    close() {
      taking.abort();
      open.abort();
      hold(null);
      set(NOTHING);
    },
  };
}

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MissingKeyError } from "../../lib/gemini";
import { findBackup } from "../../lib/sign/backup";
import {
  ModelUnavailableError, readerFingerprint, SignReadError,
  type readSign, type Resolution, type ThinkingLevel, type Tokens,
} from "../../lib/sign/readSign";
import { findRoute } from "../../lib/sign/route";
import { parseSign, type Sign } from "../../lib/sign/schema";
import { costOf } from "./cost";
import { drawOverlay } from "./overlay";
import { isPhoto, preparePhoto, type Photo } from "./photo";
import { buildPage, type Result } from "./report";
import type { Setup } from "./setup";
import type { TestSign } from "./testSet";

export type RunOptions = {
  photosDir: string;
  resultsDir: string;
  setups: Setup[];
  only?: string;
  delayMs: number;
  resolution: Resolution;
  /** The right answers, for the results page only. */
  testSet?: TestSign[];
};

type Dependencies = {
  read: typeof readSign;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
};

type Saved = {
  key: string;
  model: string;
  thinking?: ThinkingLevel;
  resolution: Resolution;
  readAt: string;
  seconds: number;
  calls: number;
  tokens: Tokens | null;
  /** Gemini's answer, unchanged. It is checked again on every run, so fixes to our code reach it for free. */
  reading: unknown;
};

export function cacheKey(parts: {
  photo: Buffer; model: string; thinking?: ThinkingLevel; resolution: Resolution; fingerprint: string;
}): string {
  return createHash("sha256")
    .update(JSON.stringify([parts.model, parts.thinking ?? null, parts.resolution, parts.fingerprint]))
    .update(parts.photo)
    .digest("hex");
}

type Reading = { sign: Sign; seconds: number; tokens: Tokens | null };

async function load(file: string, key: string): Promise<Reading | null> {
  try {
    const saved = JSON.parse(await readFile(file, "utf8")) as Saved;
    if (saved.key !== key) return null;
    return { sign: parseSign(saved.reading), seconds: saved.seconds, tokens: saved.tokens };
  } catch {
    return null;
  }
}

async function findPhotos({ photosDir, only }: RunOptions): Promise<string[]> {
  const photos = existsSync(photosDir) ? (await readdir(photosDir)).filter(isPhoto).sort() : [];
  if (photos.length === 0) throw new Error(`No photos found. Put HEIC, JPEG, PNG or WebP photos in ${photosDir}`);
  if (only === undefined) return photos;
  if (!photos.includes(only)) throw new Error(`No photo called ${only}. Found: ${photos.join(", ")}`);
  return [only];
}

/** Reads every photo with every setup, saves what it finds, and builds results/index.html. */
export async function runSigns(options: RunOptions, { read, sleep, log }: Dependencies): Promise<Result[]> {
  const { photosDir, resultsDir, setups, delayMs, resolution } = options;
  const photos = await findPhotos(options);
  const results: Result[] = [];
  const unavailable = new Map<string, string>();
  let hasCalled = false;

  for (const photo of photos) {
    const source = join(photosDir, photo);
    const folder = join(resultsDir, photo);
    let original: Buffer;
    let prepared: Photo;
    try {
      await mkdir(folder, { recursive: true });
      original = await readFile(source);
      prepared = await preparePhoto(source, join(folder, "photo.jpg"));
    } catch (error) {
      const message = `Couldn't open this photo: ${(error as Error).message}`;
      log(`${photo}: ${message}`);
      results.push(...setups.map(({ name }): Result => ({ ok: false, photo, model: name, error: message })));
      continue;
    }

    for (const { name: setup, model, thinking } of setups) {
      const name = `${setup.replace(/[^\w.@-]/g, "_")}.${resolution}`;
      // Keyed on the original photo, so a new version of sips or sharp doesn't spend quota again.
      const key = cacheKey({ photo: original, model, thinking, resolution, fingerprint: readerFingerprint });
      try {
        let result = await load(join(folder, `${name}.json`), key);
        const cached = result !== null;
        if (!result) {
          const reason = unavailable.get(model);
          if (reason) throw new Error(`Skipped: ${reason}`);
          if (hasCalled) await sleep(delayMs);
          hasCalled = true;
          log(`${photo}: reading with ${setup}...`);
          const image = { data: prepared.data, mimeType: "image/jpeg" };
          const { sign, raw, ms, calls, tokens } = await read(image, model, { resolution, thinking });
          result = { sign, seconds: ms / 1000, tokens };
          const saved: Saved = {
            key, model, thinking, resolution, readAt: new Date().toISOString(),
            seconds: result.seconds, calls, tokens, reading: raw,
          };
          await writeFile(join(folder, `${name}.json`), JSON.stringify(saved, null, 2));
        }
        const { sign, seconds, tokens } = result;
        const cost = costOf(model, tokens);
        const green = findRoute(sign, prepared);
        const backup = green && findBackup(sign, prepared, green);
        const overlay = `${photo}/${name}.overlay.jpg`;
        await drawOverlay(join(folder, "photo.jpg"), prepared, sign, { green, backup }, join(resultsDir, overlay));
        log(`${photo}: ${setup} ${cached ? "already saved" : `took ${seconds.toFixed(1)} s`}`);
        results.push({ ok: true, photo, model: setup, seconds, tokens, cost, cached, sign, green, backup, overlay });
      } catch (error) {
        if (error instanceof MissingKeyError) throw error;
        const { message } = error as Error;
        if (error instanceof ModelUnavailableError) unavailable.set(model, message);
        if (error instanceof SignReadError) await writeFile(join(folder, `${name}.failed.txt`), error.rawText);
        log(`${photo}: ${setup} failed. ${message}`);
        results.push({ ok: false, photo, model: setup, error: message });
      }
    }
  }

  await writeFile(join(resultsDir, "index.html"), buildPage(results, options.testSet));
  return results;
}

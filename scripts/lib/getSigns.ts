import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

/** Wikimedia can block requests that don't say what they are for. */
export const USER_AGENT = "evacuation-map-test/1.0 (downloads 15 openly licensed photos once, for image reading tests)";
const WAIT_MS = 1_000;
const TIMEOUT_MS = 60_000;

type Dependencies = {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
};

/** Decodes the whole picture, so a download that was cut short doesn't pass. */
async function checkOpens(data: Buffer): Promise<void> {
  await sharp(data, { failOn: "truncated" }).stats();
}

/** Downloads the photos that aren't in `dir` yet, and returns the ones that can't be used. */
export async function getSigns(
  signs: { file: string; url: string }[],
  dir: string,
  { fetch, sleep, log }: Dependencies,
): Promise<{ file: string; error: string }[]> {
  await mkdir(dir, { recursive: true });
  const failed: { file: string; error: string }[] = [];
  let hasDownloaded = false;
  for (const { file, url } of signs) {
    const path = join(dir, file);
    try {
      if (existsSync(path)) {
        await checkOpens(await readFile(path));
        log(`${file}: already there`);
        continue;
      }
      if (hasDownloaded) await sleep(WAIT_MS);
      hasDownloaded = true;
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`The server answered ${response.status} ${response.statusText}`.trim());
      const data = Buffer.from(await response.arrayBuffer());
      // Checked before saving, because a file that is there is skipped next time.
      await checkOpens(data);
      await writeFile(path, data);
      log(`${file}: downloaded`);
    } catch (error) {
      const { message: what, cause } = error as Error;
      const message = cause instanceof Error ? `${what} (${cause.message})` : what;
      log(`${file}: failed. ${message}`);
      failed.push({ file, error: message });
    }
  }
  return failed;
}

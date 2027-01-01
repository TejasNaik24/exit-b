import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { liveRead, READER, ReadError } from "../lib/reading/live";
import { describeRecording } from "../lib/reading/record";
import type { Recorded } from "../lib/reading/rhythm";
import { fail, loadEnv } from "./lib/env";

// Sends one photo to Gemini and writes down when which event came, without the photo, IDs and signatures.
// This uses up one of the day's readings, also when it fails.

const LIMIT_MS = 285_000; // as on the site

async function main() {
  const { values } = parseArgs({
    options: {
      "yes-one-real-reading": { type: "boolean", default: false },
      photo: { type: "string", default: "results/second-score/01-japan-hotel.jpg/photo.jpg" },
      out: { type: "string", default: "lib/reading/fixtures/hotel-live.json" },
    },
  });
  const { photo, out } = values;
  if (!values["yes-one-real-reading"]) {
    throw new Error("This uses up one of the day's 20 readings. If you want that, add --yes-one-real-reading");
  }
  const broken = out.replace(/(\.json)?$/, ".failed.json");
  for (const file of [out, broken]) {
    if (existsSync(file)) throw new Error(`${file} is there already. Move it away first, or choose another --out`);
  }
  const jpeg = readFileSync(photo);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error(`${photo} isn't a JPEG`);
  mkdirSync(dirname(out), { recursive: true }); // Before the call, so its answer can't be lost over a missing folder.

  loadEnv();
  console.log(`Asking ${READER.model}@${READER.thinking} at ${process.env.GOOGLE_GEMINI_BASE_URL || "Google"}. This can take a minute or more.`);
  const recording: Recorded[] = [];
  let problem: string | undefined;
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(new ReadError("too_slow")), LIMIT_MS);
  // After Ctrl+C, what came so far still gets saved. A second one ends it at once.
  for (const name of ["SIGINT", "SIGTERM"] as const) process.once(name, () => stop.abort(new ReadError("cancelled")));
  try {
    await liveRead(jpeg, () => {}, stop.signal, { secondTry: false, record: (event) => recording.push(event) });
  } catch (error) {
    // Only our own code: Google's error has the photo in it.
    problem = error instanceof ReadError ? error.code : "server";
    console.error(`It didn't work: ${problem}`);
  } finally {
    clearTimeout(limit);
  }

  if (recording.length > 0) {
    const file = problem ? broken : out;
    writeFileSync(file, `[\n${recording.map((each) => JSON.stringify(each)).join(",\n")}\n]\n`);
    console.log([`${recording.length} events are in ${file}`, ...describeRecording(recording)].join("\n\n"));
  }
  if (problem) process.exit(1);
}

main().catch(fail);

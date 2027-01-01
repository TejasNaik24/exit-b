import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { readSign } from "../lib/sign/readSign";
import { fail, loadEnv } from "./lib/env";
import { TABLE_HEAD, tableRow } from "./lib/report";
import { runSigns } from "./lib/run";
import { parseSetup } from "./lib/setup";
import { testSet } from "./lib/testSet";

const DEFAULT_MODELS = "gemini-3.5-flash-lite,gemini-helium";

async function main() {
  loadEnv();
  const { values } = parseArgs({
    options: {
      models: { type: "string", default: DEFAULT_MODELS },
      only: { type: "string" },
      delay: { type: "string", default: "5" },
      resolution: { type: "string", default: "high" },
    },
  });
  const setups = values.models.split(",").map((name) => name.trim()).filter(Boolean).map(parseSetup);
  const delay = Number(values.delay);
  const { resolution } = values;
  if (setups.length === 0) throw new Error("--models needs at least one model ID");
  if (!(delay >= 0)) throw new Error("--delay needs a number of seconds");
  if (resolution !== "high" && resolution !== "ultra_high") {
    throw new Error("--resolution must be high or ultra_high");
  }

  const results = await runSigns(
    {
      photosDir: resolve("test-signs"),
      resultsDir: resolve("results"),
      setups,
      only: values.only,
      delayMs: delay * 1000,
      resolution,
      testSet,
    },
    {
      read: readSign,
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      log: console.log,
    },
  );

  const rows = [TABLE_HEAD, ...results.map(tableRow)];
  const widths = TABLE_HEAD.map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  console.log();
  for (const row of rows) console.log(row.map((cell, column) => cell.padEnd(widths[column])).join("  ").trimEnd());
  console.log(`\nCompare the pictures: ${resolve("results/index.html")}`);
}

main().catch(fail);

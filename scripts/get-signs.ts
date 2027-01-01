import { resolve } from "node:path";
import { fail } from "./lib/env";
import { getSigns } from "./lib/getSigns";
import { testSet } from "./lib/testSet";

async function main() {
  const failed = await getSigns(testSet, resolve("test-signs"), {
    fetch,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: console.log,
  });
  console.log(`\n${testSet.length - failed.length} of ${testSet.length} photos are ready in test-signs/`);
  if (failed.length === 0) return;
  console.log("These failed. Delete any that are there but don't open, then run this again:");
  for (const { file, error } of failed) console.log(`- ${file}: ${error}`);
  process.exitCode = 1;
}

main().catch(fail);

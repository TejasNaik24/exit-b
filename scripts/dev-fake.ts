import { spawn } from "node:child_process";
import { fail } from "./lib/env";
import { startFakeGemini } from "./fake-gemini";

// npm run dev:fake: the app as `npm run dev` starts it, but with the pretend Gemini. No reading of the day is used up,
// and no photo leaves this computer.

async function main() {
  const gemini = await startFakeGemini();
  const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", ...process.argv.slice(2)], {
    stdio: "inherit",
    // What is set here wins over .env.local, so Next.js never sees the real key.
    env: { ...process.env, GEMINI_API_KEY: "fake", GOOGLE_GEMINI_BASE_URL: gemini.url },
  });
  console.log(`Pretend Gemini: ${gemini.url} (open it to choose what it answers)`);

  // Ctrl+C reaches both. Anything else that stops this one has to stop Next.js too.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => next.kill(signal));
  process.on("exit", () => next.kill());
  next.on("exit", (code) => process.exit(code ?? 0));
}

main().catch(fail);

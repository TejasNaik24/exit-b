import { existsSync } from "node:fs";

// Next.js loads .env.local by itself. Scripts have to ask.
export function loadEnv(): void {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
}

export function fail(error: unknown): never {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

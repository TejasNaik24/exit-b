import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

// The schema would bring zod along, 95 KB. Types cost nothing.
test("the browser's files need nothing but each other", () => {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(`lib/reading/${file}.ts`, "utf8");
    for (const [, from] of code.matchAll(/^(?:import|export) (?!type )[^;]*?from "([^"]+)"/gm)) {
      expect(`${file} needs ${from}`).toMatch(/needs \.\/\w+$/);
      visit(from.slice(2));
    }
  };
  for (const file of ["events", "pieces", "replay", "request", "rhythm"]) visit(file);
  expect([...seen].sort()).toEqual(["events", "found", "google", "liveRhythm", "pieces", "replay", "request", "rhythm"]);
});

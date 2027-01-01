import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { sourcePage, testSet } from "./testSet";

test("CREDITS.md names the author, license and source of every photo", () => {
  const lines = readFileSync("CREDITS.md", "utf8").split("\n");
  for (const sign of testSet) {
    const line = lines.find((text) => text.includes(sign.file)) ?? "";
    for (const part of [sign.author, `[${sign.license}](`, `(${sourcePage(sign)})`]) {
      expect(line, sign.file).toContain(part);
    }
  }
});

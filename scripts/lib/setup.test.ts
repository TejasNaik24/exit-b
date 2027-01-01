import { expect, test } from "vitest";
import { parseSetup } from "./setup";

test("a model can have a thinking level after an @", () => {
  expect(parseSetup("gemini-helium@low")).toEqual({ name: "gemini-helium@low", model: "gemini-helium", thinking: "low" });
});

test("a model without one keeps its own default", () => {
  expect(parseSetup("gemini-helium")).toEqual({ name: "gemini-helium", model: "gemini-helium" });
});

test.each(["gemini-helium@fast", "gemini-helium@", "gemini-helium@low@high", "@low"])("refuses %s", (text) => {
  expect(() => parseSetup(text)).toThrow(/minimal, low, medium, high, xhigh/);
});

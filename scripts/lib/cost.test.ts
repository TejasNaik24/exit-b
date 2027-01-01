import { describe, expect, test } from "vitest";
import { costOf } from "./cost";

describe("costOf", () => {
  test("charges input and output at their own price, and thinking as output", () => {
    const tokens = { input: 1_000_000, output: 600_000, thinking: 400_000 };
    expect(costOf("gemini-3.5-flash-lite", tokens)).toBeCloseTo(0.3 + 2.5);
    expect(costOf("gemini-helium", tokens)).toBeCloseTo(1.5 + 7.5);
  });

  test("is unknown without a price or a token count, never zero", () => {
    expect(costOf("another-model", { input: 1, output: 1, thinking: 1 })).toBeNull();
    expect(costOf("gemini-helium", null)).toBeNull();
  });
});

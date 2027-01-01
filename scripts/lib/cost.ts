import type { Tokens } from "../../lib/sign/readSign";

// US dollars per million tokens: standard paid tier, with images at the same price as text.
// Checked on 31 December 2026 at https://aistudio.google.com/docs/pricing
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-helium": { input: 1.5, output: 7.5 },
};

/** What a reading costs on the paid tier, in dollars. null if the price or the token counts are missing. */
export function costOf(model: string, tokens: Tokens | null): number | null {
  const price = PRICES[model];
  if (!price || !tokens) return null;
  // Thinking is billed as output.
  return (tokens.input * price.input + (tokens.output + tokens.thinking) * price.output) / 1_000_000;
}

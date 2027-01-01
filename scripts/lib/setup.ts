import { THINKING_LEVELS, type ThinkingLevel } from "../../lib/sign/readSign";

/** A model, and how hard it should think. Without a level, the model uses its own default. */
export type Setup = { name: string; model: string; thinking?: ThinkingLevel };

/** Reads "gemini-helium@low" or "gemini-helium". */
export function parseSetup(name: string): Setup {
  const [model, level, ...rest] = name.split("@");
  if (model && level === undefined) return { name, model };
  const thinking = THINKING_LEVELS.find((known) => known === level);
  if (!model || !thinking || rest.length > 0) {
    throw new Error(`"${name}" should be a model ID, or a model ID and a thinking level like gemini-helium@low. Levels: ${THINKING_LEVELS.join(", ")}`);
  }
  return { name, model, thinking };
}

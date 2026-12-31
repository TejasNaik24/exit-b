import { GoogleGenAI } from "@google/genai";

export class MissingKeyError extends Error {
  constructor() {
    super("No Gemini key found. Paste it after GEMINI_API_KEY= in .env.local, in the project folder.");
    this.name = "MissingKeyError";
  }
}

// Server only. The key has no NEXT_PUBLIC_ prefix, so Next.js never sends it to the browser.
export function getGemini(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new MissingKeyError();
  return new GoogleGenAI({ apiKey });
}

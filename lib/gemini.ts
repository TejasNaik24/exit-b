import { GoogleGenAI } from "@google/genai";

export class MissingKeyError extends Error {
  constructor() {
    super("No Gemini key found. Paste it after GEMINI_API_KEY= in .env.local, in the project folder.");
    this.name = "MissingKeyError";
  }
}

/**
 * Server only. The key has no NEXT_PUBLIC_ prefix, so Next.js never sends it to the browser.
 * With a signal, every request stops with it. Giving it only to the SDK's own calls isn't enough, see `stoppable`.
 */
export function getGemini(signal?: AbortSignal): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new MissingKeyError();
  return new GoogleGenAI({ apiKey, ...(signal && { httpOptions: { fetch: stoppable(signal) } }) });
}

/**
 * The SDK and Next.js copy a request several times on its way out. Each copy only follows the one before it, and Node
 * forgets that link when it cleans up memory. So here the last copy gets the signal itself.
 */
const stoppable =
  (signal: AbortSignal): typeof fetch =>
  async (input, init) => {
    const request = new Request(input, init);
    const { url, method, headers } = request;
    return fetch(url, { method, headers, body: (await request.text()) || undefined, signal });
  };

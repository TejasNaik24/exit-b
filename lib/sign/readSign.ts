import { createHash } from "node:crypto";
import { getGemini } from "../gemini";
import { parseSign, signJsonSchema, type Sign } from "./schema";

const SYSTEM_PROMPT = `You transcribe evacuation maps from photos of signs. People may rely on the result to leave a building, so accuracy matters more than completeness.

Report only what is drawn on the sign:
- Never guess or add an exit, hallway, door or route that isn't drawn.
- Escape ladders, chutes and other escape equipment are not exits. Leave them out and mention them in "unsure".
- If something is blurry, cut off, hidden by glare or ambiguous, leave it out or use null, and say so in "unsure".
- Use null or [] when the sign doesn't show something.

Points are [y, x], y first, from 0 to 1000 across the whole photo. [0, 0] is the top left corner of the photo.

Hallways:
- Put a node in the middle of the hallway wherever hallways meet (junction), bend (corner) or stop (deadend).
- Join nodes with an edge only when you can walk straight between them along one hallway, without passing another node.
- Give every exit, staircase, elevator and refuge area its own node, joined by a short edge to a node in the hallway outside it.
- Don't add a node for the you-are-here marker. Give its position in "youAreHere".

You are here: the marker has to be on the floor plan itself. Ignore the sample in the legend. If a label points to the spot, give the spot, not the label. If there is no marker on the floor plan, use null.

Doors: list each door that opens onto a hallway, placed on the side of the hallway where it is drawn.

Printed routes: follow each arrow or coloured path from the you-are-here marker all the way to the exit it leads to, listing every node on the way. Neighbouring IDs must be joined by an edge. List the primary route first.

If the photo isn't an evacuation map, set isEvacuationMap to false, use null for single values and [] for lists.`;

const REQUEST = "Transcribe the evacuation map in this photo.";

/** Changes whenever the prompt or schema does, so saved readings know when they are out of date. */
export const readerFingerprint = createHash("sha256")
  .update(SYSTEM_PROMPT + REQUEST + JSON.stringify(signJsonSchema))
  .digest("hex")
  .slice(0, 12);

export type Resolution = "high" | "ultra_high";

// Not every model supports every level. Gemini rejects the call if it doesn't.
export const THINKING_LEVELS = ["minimal", "low", "medium", "high", "xhigh"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

type TextInput = { type: "text"; text: string };
type ImageInput = { type: "image"; data: string; mime_type: string; resolution: Resolution };

export type CreateFn = (request: {
  model: string;
  store: false;
  system_instruction: string;
  input: (ImageInput | TextInput)[];
  generation_config?: { thinking_level: ThinkingLevel };
  response_format: { type: "text"; mime_type: "application/json"; schema: Record<string, unknown> };
}) => Promise<{
  status?: string;
  output_text?: string;
  continuation_ids?: string[];
  usage?: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number };
}>;

/** What Gemini counted for one reading, over every call it took. `output` doesn't include `thinking`. */
export type Tokens = { input: number; output: number; thinking: number };

/** The model is out of quota or too busy. Trying again soon won't help. */
export class ModelUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelUnavailableError";
  }
}

/** Gemini answered twice and neither answer was usable. */
export class SignReadError extends Error {
  constructor(message: string, readonly rawText: string) {
    super(message);
    this.name = "SignReadError";
  }
}

const TIMEOUT_MS = 600_000; // gemini-helium took 162 s on a simple sign.
const BACKOFF_MS = [2_000, 4_000, 8_000, 16_000, 32_000];
const LONGEST_WAIT_MS = 120_000;
// Busy answers seem to count toward the daily limit. On the free tier that is only 20 for gemini-3.8-flash and gemini-helium.
const BUSY_RETRIES = 1;

const callGemini: CreateFn = (request) =>
  getGemini().interactions.create(request, {
    // The SDK would retry on its own, which hides the real response time and wastes daily quota.
    retries: { strategy: "none" },
    timeout_ms: TIMEOUT_MS,
  });

/** For a long answer the SDK makes several requests, and wraps an error from any but the first. */
function unwrap(error: unknown): unknown {
  const { status, cause } = error as { status?: number; cause?: unknown };
  return status === undefined && cause instanceof Error ? cause : error;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type ApiErrorBody = { code?: unknown; message?: unknown };
type ApiErrorLike = {
  status?: number;
  headers?: Headers;
  error?: ApiErrorBody & { error?: ApiErrorBody };
};

const bodyOf = ({ error }: ApiErrorLike): ApiErrorBody => error?.error ?? error ?? {};

/** The docs give daily limits their own code, but real ones only differ from a short pause in their wording. */
export function isDailyLimit(error: ApiErrorLike): boolean {
  const { code, message } = bodyOf(error);
  return error.status === 429 && (code === "quota_exceeded" || /per day/i.test(String(message)));
}

function waitBefore(retry: number, headers?: Headers): number {
  const asked = Number(headers?.get("retry-after"));
  if (asked > 0) return asked * 1000;
  return (BACKOFF_MS[retry] ?? 0) * (1 + Math.random() * 0.25);
}

/** Reads one evacuation map. The answer is checked, but only as good as what Gemini saw. */
export async function readSign(
  photo: { data: Buffer; mimeType: string },
  model: string,
  options: {
    resolution?: Resolution;
    /** Left out, the model uses its own default. */
    thinking?: ThinkingLevel;
    create?: CreateFn;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<{ sign: Sign; raw: unknown; ms: number; calls: number; tokens: Tokens | null }> {
  const { resolution = "high", thinking, create = callGemini, sleep = pause } = options;
  const image: ImageInput = {
    type: "image",
    data: photo.data.toString("base64"),
    mime_type: photo.mimeType,
    resolution,
  };
  let ms = 0;
  let calls = 0;
  let tokens: Tokens | null = { input: 0, output: 0, thinking: 0 };

  function addTokens(usage: Awaited<ReturnType<CreateFn>>["usage"]) {
    // Too few would look like a bargain, so one missing count makes the total unknown.
    if (!tokens || usage?.total_input_tokens === undefined || usage.total_output_tokens === undefined) {
      tokens = null;
      return;
    }
    tokens.input += usage.total_input_tokens;
    tokens.output += usage.total_output_tokens;
    tokens.thinking += usage.total_thought_tokens ?? 0;
  }

  async function ask(text: string) {
    for (let retry = 0; ; retry++) {
      const start = performance.now();
      calls++;
      try {
        const answer = await create({
          model,
          store: false,
          system_instruction: SYSTEM_PROMPT,
          input: [image, { type: "text", text }],
          ...(thinking && { generation_config: { thinking_level: thinking } }),
          response_format: { type: "text", mime_type: "application/json", schema: signJsonSchema },
        });
        ms += performance.now() - start;
        calls += Math.max(0, (answer.continuation_ids?.length ?? 1) - 1);
        addTokens(answer.usage);
        return answer;
      } catch (thrown) {
        const error = unwrap(thrown);
        const { status, headers } = error as ApiErrorLike;
        if (status !== 429 && status !== 503) throw error;
        const { message } = bodyOf(error as ApiErrorLike);
        if (isDailyLimit(error as ApiErrorLike)) {
          throw new ModelUnavailableError(`${model} has reached its daily limit. ${message}`);
        }
        const wait = waitBefore(retry, headers);
        if (retry === (status === 503 ? BUSY_RETRIES : BACKOFF_MS.length) || wait > LONGEST_WAIT_MS) {
          const problem = status === 503 ? "too busy" : "still rate limited";
          throw new ModelUnavailableError(`${model} is ${problem}. ${message}`);
        }
        await sleep(wait);
      }
    }
  }

  let request = REQUEST;
  for (let attempt = 1; ; attempt++) {
    const { status, output_text: text = "" } = await ask(request);
    try {
      if (status !== "completed") throw new Error(`The answer was not finished (status: ${status})`);
      const raw: unknown = JSON.parse(text);
      return { sign: parseSign(raw), raw, ms: Math.round(ms), calls, tokens };
    } catch (error) {
      const problem = (error as Error).message;
      if (attempt === 2) throw new SignReadError(`Unusable reading, twice. ${problem}`, text);
      request = `${REQUEST}\n\nYour last answer was rejected:\n${problem}\n\nYour last answer:\n${text}\n\nLook at the photo again and return a corrected answer.`;
    }
  }
}

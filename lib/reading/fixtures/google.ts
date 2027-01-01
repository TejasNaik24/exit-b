import type { GoogleEvent } from "../google";
import { cut, type Rhythm } from "../rhythm";

// What Google sends while Gemini reads a sign, written after its docs (aistudio.google.com/docs/streaming and
// /thinking). For the tests and for the pretend Gemini.

export const HEADINGS = [
  "Locating the you-are-here marker",
  "Tracing the hallways",
  "Checking which hallways connect to the stairwells on both sides", // too long to show
  "Matching doors to hallways",
  "Following the printed route",
  "Double-checking the exits",
];

const WRITING_STARTS = 0.78;
const STEPS = 100;

/** Made up, for tests with many headings: a slow reading that thinks for most of the time and then writes evenly. */
export const SLOW_RHYTHM: Rhythm = {
  seconds: 120,
  thoughts: [0.04, 0.17, 0.3, 0.43, 0.56, 0.69].map((at) => ({ at, heading: null })),
  text: Array.from({ length: STEPS }, (_, i) => [WRITING_STARTS + ((1 - WRITING_STARTS) * i) / STEPS, (i + 1) / STEPS]),
};

export type Timed = { at: number; event: GoogleEvent };

/** Google's events for one answer. `at` is a share of the total time. */
export function googleEvents(
  answer: string,
  options: {
    rhythm?: Rhythm;
    /** Null: Gemini thinks without saying what about. */
    headings?: string[] | null;
    status?: string;
  } = {},
): Timed[] {
  const { rhythm = SLOW_RHYTHM, headings = HEADINGS, status = "completed" } = options;
  const words = [
    ...rhythm.thoughts.map(({ at, heading }, i) => ({
      at,
      type: "thought" as const,
      text: headings && `**${heading ?? headings[i % headings.length]}**\n\nI'm looking at the sign again, part by part.`,
    })),
    ...cut(answer, rhythm).map((part) => ({ ...part, type: "model_output" as const })),
  ].sort((a, b) => a.at - b.at);

  const events: Timed[] = [];
  const push = (at: number, event: object) => events.push({ at, event: event as GoogleEvent });
  const interaction = { id: "v1_pretend", object: "interaction", model: "gemini-helium" };
  // In the real recording nothing at all came before the first thought.
  const first = words[0]?.at ?? 0;
  push(first, { event_type: "interaction.created", interaction: { ...interaction, status: "in_progress" } });
  push(first, { event_type: "interaction.status_update", interaction_id: interaction.id, status: "in_progress" });

  let index = -1;
  let open: string | null = null;
  const stop = (at: number) => {
    if (open === "thought") push(at, { event_type: "step.delta", index, delta: { type: "thought_signature", signature: "pretend" } });
    if (open) push(at, { event_type: "step.stop", index });
  };
  for (const { at, type, text } of words) {
    const part = { type: "text", text };
    if (type !== open) {
      stop(at);
      open = type;
      index++;
      // The first words of a step are in its start, as in Google's sample.
      const first = text === null ? {} : type === "thought" ? { summary: [part] } : { content: [part] };
      push(at, { event_type: "step.start", index, step: { type, ...first } });
    } else if (type === "model_output") {
      push(at, { event_type: "step.delta", index, delta: part });
    } else if (text !== null) {
      push(at, { event_type: "step.delta", index, delta: { type: "thought_summary", content: part } });
    }
  }
  stop(1);
  const usage = { total_input_tokens: 1200, total_output_tokens: 1800, total_thought_tokens: 4000 };
  push(1, { event_type: "interaction.completed", interaction: { ...interaction, status, usage } });
  return events;
}

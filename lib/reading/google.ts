import type { Interactions } from "@google/genai";

export type GoogleEvent = Interactions.InteractionSSEEvent;

/**
 * The words in one of Google's events, or null if it's about something else. A step's first words can already be in
 * step.start: reading only step.delta could lose the opening bracket of the answer.
 */
export function wordsIn(event: GoogleEvent): { from: "thought" | "answer"; text: string } | null {
  const textOf = (part?: { type?: string; text?: string }) => (part?.type === "text" ? (part.text ?? "") : "");
  if (event?.event_type === "step.start") {
    const { step } = event;
    if (step?.type === "model_output") return { from: "answer", text: (step.content ?? []).map(textOf).join("") };
    if (step?.type === "thought") {
      // Each thought begins on its own line.
      return { from: "thought", text: (step.summary ?? []).map((part) => `\n${textOf(part)}`).join("") };
    }
  }
  if (event?.event_type === "step.delta") {
    const { delta } = event;
    if (delta?.type === "text") return { from: "answer", text: delta.text ?? "" };
    if (delta?.type === "thought_summary") return { from: "thought", text: textOf(delta.content) };
  }
  return null;
}

const HEADING = /^\s*\*\*([^*]+)\*\*\s*$/;

/** Takes Gemini's thoughts in any cuts and hands out the bold lines they often begin with. Google doesn't promise them. */
export function createHeadingReader(onHeading: (heading: string) => void): (more: string) => void {
  let line = "";
  let heading = "";
  return (more) => {
    // A summary doesn't always end with a new line. Then the next heading stands right behind its last word.
    const boldIsOpen = line.split("**").length % 2 === 0;
    if (more.startsWith("**") && /\S$/.test(line) && !boldIsOpen) line = "";
    const lines = (line + more).split("\n");
    line = lines[lines.length - 1];
    for (const each of lines) {
      const found = HEADING.exec(each)?.[1].trim();
      if (found && found !== heading) onHeading((heading = found));
    }
  };
}

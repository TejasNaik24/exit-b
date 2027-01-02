import { isMarkKey, type MarkKey } from "../floor/mark";

// What the keys do on the floor. Left and right go through the steps of the directions. On a map without a dot,
// the arrows first bring a mark to where someone is.

/** What needs the arrow keys itself, and what needs Enter. A switch needs neither, only the space bar. */
const USES_ARROWS = "input:not([type=checkbox]), textarea, select, [contenteditable], [role=slider], [role=tablist], [role=radiogroup], dialog";
const USES_ENTER = "button, a, summary, input:not([type=checkbox])";

/** The step after this one, or before it. Before the first one comes null, the whole way. */
export function walkTo(step: number | null, by: number, count: number): number | null {
  const next = Math.min(count - 1, (step ?? -1) + by);
  return next < 0 ? null : next;
}

/** 1 for the next step, -1 for the one before, 0 for any other key. */
export function stepKey(event: KeyboardEvent): number {
  return !isForFloor(event) ? 0 : event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
}

/** An arrow moves the mark, and Enter means: here. */
export function markKey(event: KeyboardEvent): MarkKey | "Enter" | null {
  if (!isForFloor(event)) return null;
  if (event.key === "Enter") return isIn(event, USES_ENTER) ? null : "Enter";
  return isMarkKey(event.key) ? event.key : null;
}

/** Not with another key, because that means something else. And not where someone types or picks something. */
export function isForFloor(event: KeyboardEvent) {
  const { altKey, ctrlKey, metaKey, shiftKey, defaultPrevented } = event;
  return !(altKey || ctrlKey || metaKey || shiftKey || defaultPrevented || isIn(event, USES_ARROWS));
}

const isIn = ({ target }: KeyboardEvent, selector: string) => Boolean((target as Element | null)?.closest?.(selector));

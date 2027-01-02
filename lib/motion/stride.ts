import { isForFloor } from "./steps";
import type { Walk } from "./walk";

// Connects someone who walks to a mouse, a finger and the keyboard. Pull the floor toward you, and you go on.

const DRAG = 0.024; // Half hallways for every pixel.
const WHEEL = 0.012;
const LINE = 16; // Some mice count in lines, not in pixels.
const KEYS: Record<string, number> = { ArrowUp: 1, ArrowDown: -1 };

/** `step` is for people who want no movement: a key shows the next still view. Returns how to let go. */
export function stride(element: HTMLElement, walk: Pick<Walk, "push" | "hold">, { half, wake, step }: { half: number; wake(): void; step: ((by: number) => void) | null }): () => void {
  const { touchAction } = element.style;
  element.style.touchAction = "none"; // Or the browser would scroll the page.
  const ending = new AbortController();
  const { signal } = ending;
  let held: { id: number; y: number } | null = null;
  let key: string | null = null;
  const push = (by: number) => {
    walk.push(by);
    wake();
  };
  const hold = (to: number) => {
    walk.hold(to);
    wake();
  };
  const release = () => {
    if (key) hold(0);
    key = null;
  };

  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || held) return;
    element.setPointerCapture(event.pointerId);
    held = { id: event.pointerId, y: event.clientY };
  }, { signal });
  element.addEventListener("pointermove", ({ pointerId, clientY }) => {
    if (held?.id !== pointerId) return;
    push((clientY - held.y) * DRAG * half);
    held.y = clientY;
  }, { signal });
  for (const end of ["pointerup", "pointercancel"] as const) {
    element.addEventListener(end, ({ pointerId }) => { if (held?.id === pointerId) held = null; }, { signal });
  }
  element.addEventListener("wheel", (event) => {
    event.preventDefault();
    push(event.deltaY * [1, LINE, element.clientHeight][event.deltaMode] * WHEEL * half);
  }, { signal, passive: false });

  addEventListener("keydown", (event) => {
    const to = isForFloor(event) ? KEYS[event.key] : undefined;
    if (!to) return;
    event.preventDefault();
    if (step) {
      if (!event.repeat) step(to);
    } else if (key !== event.key) {
      key = event.key;
      hold(to);
    }
  }, { signal });
  addEventListener("keyup", (event) => { if (event.key === key) release(); }, { signal });
  addEventListener("blur", release, { signal });

  return () => {
    release();
    ending.abort();
    element.style.touchAction = touchAction;
  };
}

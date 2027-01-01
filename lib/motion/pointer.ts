import type { XY } from "../floor/types";

// What a mouse is over, and where someone clicks or taps. Turning the floor is neither.

const SHAKE = 6; // Pixels a hand may move during a click.

type Use = {
  /** null once it's over nothing anymore. Only for a mouse or a pen, because a finger can't be over something without touching it. */
  over(pixel: XY | null): void;
  /** `isSecond`: the second half of a double-click. */
  press(pixel: XY, isSecond: boolean): void;
};

/** Returns how to stop. */
export function watchPointer(element: HTMLElement, { over, press }: Use): () => void {
  const ending = new AbortController();
  let isOver = false;
  let pressedAt: XY | null = null; // null once it's no click anymore.
  const at = ({ clientX, clientY }: MouseEvent): XY => ({ x: clientX, y: clientY });
  const isFar = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y) > SHAKE;
  const on = <E extends MouseEvent>(type: string, run: (event: E) => void) =>
    element.addEventListener(type, (event) => run(event as E), { signal: ending.signal });
  const leave = () => {
    if (isOver) over(null);
    isOver = false;
  };

  on<PointerEvent>("pointermove", (event) => {
    if (pressedAt && isFar(at(event), pressedAt)) pressedAt = null;
    if (event.buttons !== 0 || event.pointerType === "touch") return;
    isOver = true;
    over(at(event));
  });
  on("pointerleave", leave);
  on<PointerEvent>("pointerdown", (event) => {
    if (event.pointerType !== "touch") over(null);
    isOver = false;
    pressedAt = event.isPrimary === false ? null : at(event);
  });
  on("click", (event) => {
    if (pressedAt && !isFar(at(event), pressedAt)) press(at(event), event.detail > 1);
    pressedAt = null;
  });
  return () => ending.abort();
}

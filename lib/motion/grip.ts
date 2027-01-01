import type { Hand, HandStep } from "./hand";

// Connects a hand to a mouse, a trackpad, fingers and the keyboard.

const KEYS: Record<string, HandStep> = { "+": "in", "=": "in", "-": "out", "0": "home" };
const WITH_SHIFT: Record<string, HandStep> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", "+": "in" };
const LINE = 16; // Some mice count in lines, not in pixels.
const MOST = 0.5; // No single turn of a wheel zooms more than this.

/** Only Safari has these. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

/** `wake` is called whenever something has to be drawn. Returns how to let go. */
export function grip(element: HTMLElement, hand: Hand, wake: () => void): () => void {
  const { touchAction } = element.style;
  element.style.touchAction = "none"; // Or the browser would scroll and zoom the page.
  const ending = new AbortController();
  const held = new Set<number>();
  const at = ({ clientX, clientY }: { clientX: number; clientY: number }) => ({ x: clientX, y: clientY });

  function on<E extends Event>(type: string, run: (event: E) => void) {
    element.addEventListener(type, (event) => run(event as E), { signal: ending.signal, passive: false });
  }
  const cancel = () => {
    held.clear();
    hand.cancel();
    wake();
  };

  on<PointerEvent>("pointerdown", (event) => {
    if (event.button !== 0) return;
    element.setPointerCapture(event.pointerId);
    held.add(event.pointerId);
    hand.press(event.pointerId, at(event), event.pointerType === "mouse" ? "mouse" : "touch", event.timeStamp);
    wake();
  });
  on<PointerEvent>("pointermove", (event) => {
    if (!held.has(event.pointerId)) return;
    hand.drag(event.pointerId, at(event), event.timeStamp);
    wake();
  });
  on<PointerEvent>("pointerup", (event) => {
    if (!held.delete(event.pointerId)) return;
    hand.release(event.pointerId, event.timeStamp);
    wake();
  });
  on("pointercancel", cancel);

  const zoom = (event: { clientX: number; clientY: number }, amount: number) => {
    if (amount === 0) return;
    hand.wheel(at(event), amount);
    wake();
  };
  on<WheelEvent>("wheel", (event) => {
    event.preventDefault();
    const pixels = event.deltaY * [1, LINE, element.clientHeight][event.deltaMode];
    const amount = -pixels * (event.ctrlKey ? 0.01 : 0.0015); // Pinching on a trackpad comes as a wheel with Ctrl.
    zoom(event, Math.min(MOST, Math.max(-MOST, amount)));
  });
  let scale = 1;
  on<GestureEvent>("gesturestart", (event) => {
    event.preventDefault();
    scale = event.scale;
  });
  on<GestureEvent>("gesturechange", (event) => {
    event.preventDefault();
    if (held.size === 0) zoom(event, Math.log(event.scale / scale));
    scale = event.scale;
  });

  on<KeyboardEvent>("keydown", (event) => {
    const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
    const step = (shiftKey ? WITH_SHIFT : KEYS)[key];
    if (!step || altKey || ctrlKey || metaKey) return;
    event.preventDefault();
    hand.step(step);
    wake();
  });

  return () => {
    ending.abort();
    element.style.touchAction = touchAction;
    if (held.size > 0) cancel();
  };
}

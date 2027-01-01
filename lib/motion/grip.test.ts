import { beforeEach, describe, expect, test, vi } from "vitest";
import { grip } from "./grip";
import type { Hand } from "./hand";

const hand = {
  press: vi.fn(), drag: vi.fn(), release: vi.fn(), cancel: vi.fn(), wheel: vi.fn(), step: vi.fn(),
  isDragging: vi.fn(() => false), isHome: vi.fn(() => true), view: vi.fn(), next: vi.fn(),
} satisfies Hand;
const wake = vi.fn();

class PretendElement extends EventTarget {
  style: Record<string, string> = { touchAction: "auto" };
  clientHeight = 800;
  captured: number[] = [];
  setPointerCapture(id: number) {
    this.captured.push(id);
  }
}

let element: PretendElement;
let letGo: () => void;
/** Returns whether the page was kept from doing its own thing. */
function send(type: string, details: object = {}, now = 0): boolean {
  const event = Object.assign(new Event(type, { cancelable: true, bubbles: true }), {
    button: 0, pointerId: 1, pointerType: "mouse", clientX: 0, clientY: 0, deltaY: 0, deltaMode: 0,
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...details,
  });
  Object.defineProperty(event, "timeStamp", { value: now });
  return !element.dispatchEvent(event);
}

beforeEach(() => {
  vi.clearAllMocks();
  element = new PretendElement();
  letGo = grip(element as unknown as HTMLElement, hand, wake);
});

describe("with a mouse or fingers", () => {
  test("holds on, even when the pointer leaves the floor", () => {
    send("pointerdown", { clientX: 10, clientY: 20 }, 100);
    send("pointermove", { clientX: 15, clientY: 30 }, 116);
    send("pointerup", { clientX: 15, clientY: 30 }, 130);
    expect(element.captured).toEqual([1]);
    expect(hand.press).toHaveBeenCalledWith(1, { x: 10, y: 20 }, "mouse", 100);
    expect(hand.drag).toHaveBeenCalledWith(1, { x: 15, y: 30 }, 116);
    expect(hand.release).toHaveBeenCalledWith(1, 130);
    expect(wake).toHaveBeenCalledTimes(3);
  });

  test("a pen counts as a finger", () => {
    send("pointerdown", { pointerType: "pen" });
    expect(hand.press.mock.calls[0][2]).toBe("touch");
  });

  test("leaves the right button to the browser, and ignores a mouse that only passes by", () => {
    send("pointerdown", { button: 2 });
    send("pointermove", { clientX: 15 });
    expect(hand.press).not.toHaveBeenCalled();
    expect(hand.drag).not.toHaveBeenCalled();
    expect(wake).not.toHaveBeenCalled();
  });

  test("lets go when the browser takes over", () => {
    send("pointerdown");
    send("pointercancel");
    send("pointermove", { clientX: 15 });
    expect(hand.cancel).toHaveBeenCalledOnce();
    expect(hand.drag).not.toHaveBeenCalled();
  });
});

describe("with a wheel or a trackpad", () => {
  test("scrolling up comes closer, and the page doesn't scroll", () => {
    expect(send("wheel", { deltaY: -100, clientX: 5, clientY: 6 })).toBe(true);
    expect(hand.wheel).toHaveBeenCalledWith({ x: 5, y: 6 }, 0.15);
  });

  test("pinching on a trackpad does more with less", () => {
    send("wheel", { deltaY: -10, ctrlKey: true });
    expect(hand.wheel.mock.calls[0][1]).toBeCloseTo(0.1);
  });

  test("lines and pages count as pixels, and one jerk never does too much", () => {
    send("wheel", { deltaY: 3, deltaMode: 1 });
    send("wheel", { deltaY: 1, deltaMode: 2 });
    send("wheel", { deltaY: -5000 });
    expect(hand.wheel.mock.calls.map(([, amount]) => Math.round(amount * 1000) / 1000)).toEqual([-0.072, -0.5, 0.5]);
  });

  test("scrolling sideways does nothing", () => {
    expect(send("wheel", { deltaY: 0, deltaX: 50 })).toBe(true);
    expect(hand.wheel).not.toHaveBeenCalled();
  });

  test("Safari has its own events for pinching on a trackpad", () => {
    expect(send("gesturestart", { scale: 1 })).toBe(true);
    send("gesturechange", { scale: 1.5, clientX: 7, clientY: 8 });
    send("gesturechange", { scale: 3, clientX: 7, clientY: 8 });
    expect(hand.wheel.mock.calls[0]).toEqual([{ x: 7, y: 8 }, Math.log(1.5)]);
    expect(hand.wheel.mock.calls[1][1]).toBeCloseTo(Math.log(2));
  });

  test("on an iPhone they come on top of the fingers, and then only the fingers count", () => {
    send("pointerdown", { pointerId: 1, pointerType: "touch" });
    send("pointerdown", { pointerId: 2, pointerType: "touch" });
    expect(send("gesturestart", { scale: 1 })).toBe(true);
    expect(send("gesturechange", { scale: 2 })).toBe(true);
    expect(hand.wheel).not.toHaveBeenCalled();
  });
});

describe("with the keyboard", () => {
  const press = (key: string, details: object = {}) => send("keydown", { key, ...details });

  test("Shift and the arrows turn it, plus and minus zoom, 0 goes home", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) expect(press(key, { shiftKey: true })).toBe(true);
    for (const key of ["+", "=", "-", "0"]) expect(press(key)).toBe(true);
    expect(hand.step.mock.calls.flat()).toEqual(["left", "right", "up", "down", "in", "in", "out", "home"]);
    expect(wake).toHaveBeenCalledTimes(8);
  });

  test("everything else stays as it is: arrows alone are for the steps, and the browser has its own shortcuts", () => {
    for (const [key, details] of [["ArrowLeft", {}], ["a", {}], ["+", { metaKey: true }], ["-", { ctrlKey: true }], ["ArrowLeft", { shiftKey: true, altKey: true }]] as const) {
      expect(press(key, details)).toBe(false);
    }
    expect(hand.step).not.toHaveBeenCalled();
  });
});

test("after that, the page is as it was", () => {
  expect(element.style.touchAction).toBe("none");
  send("pointerdown");
  letGo();
  expect(hand.cancel).toHaveBeenCalledOnce();
  expect(element.style.touchAction).toBe("auto");
  vi.clearAllMocks();
  for (const type of ["pointerdown", "pointermove", "pointerup", "wheel", "gesturestart", "gesturechange"]) expect(send(type, { deltaY: -50, scale: 2 })).toBe(false);
  send("keydown", { key: "+" });
  for (const called of Object.values(hand)) expect(called).not.toHaveBeenCalled();
});

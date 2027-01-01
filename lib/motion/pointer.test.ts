import { beforeEach, describe, expect, test, vi } from "vitest";
import { watchPointer } from "./pointer";

const over = vi.fn();
const press = vi.fn();
let element: EventTarget;
let stop: () => void;

function send(type: string, x: number, y: number, more: object = {}) {
  element.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, pointerType: "mouse", buttons: 0, button: 0, detail: 1, ...more }));
}

beforeEach(() => {
  vi.clearAllMocks();
  element = new EventTarget();
  stop = watchPointer(element as HTMLElement, { over, press });
});

describe("a mouse", () => {
  test("is over a place until it leaves", () => {
    send("pointermove", 10, 20);
    send("pointerleave", 900, 20);
    expect(over.mock.calls).toEqual([[{ x: 10, y: 20 }], [null]]);
  });

  test("that turns the floor isn't pointing at anything", () => {
    send("pointerdown", 10, 20);
    send("pointermove", 40, 20, { buttons: 1 });
    send("pointerup", 90, 20);
    send("click", 90, 20);
    expect(over.mock.calls).toEqual([[null]]);
    expect(press).not.toHaveBeenCalled();
  });

  test("that comes back to where it was pressed has still turned the floor", () => {
    send("pointerdown", 10, 20);
    send("pointermove", 90, 20, { buttons: 1 });
    send("pointermove", 11, 20, { buttons: 1 });
    send("click", 11, 20);
    expect(press).not.toHaveBeenCalled();
  });

  test("presses a place, even if the hand shakes a little", () => {
    send("pointerdown", 10, 20);
    send("pointermove", 12, 21, { buttons: 1 });
    send("click", 12, 21);
    expect(press.mock.calls).toEqual([[{ x: 12, y: 21 }, false]]);
  });

  test("says when a click is the second half of a double-click", () => {
    for (const detail of [1, 2]) {
      send("pointerdown", 10, 20);
      send("click", 10, 20, { detail });
    }
    expect(press.mock.calls.map(([, isSecond]) => isSecond)).toEqual([false, true]);
  });
});

test("a finger only presses. It's never just over something", () => {
  send("pointerdown", 10, 20, { pointerType: "touch" });
  send("pointermove", 11, 20, { pointerType: "touch", buttons: 1 });
  send("click", 11, 20, { pointerType: "touch" });
  expect(over).not.toHaveBeenCalled();
  expect(press).toHaveBeenCalledOnce();
});

test("with two fingers it's a zoom, not a press", () => {
  send("pointerdown", 10, 20, { pointerType: "touch", isPrimary: true });
  send("pointerdown", 200, 20, { pointerType: "touch", isPrimary: false });
  send("click", 10, 20, { pointerType: "touch" });
  expect(press).not.toHaveBeenCalled();
});

test("afterwards it's quiet", () => {
  stop();
  send("pointermove", 10, 20);
  send("click", 10, 20);
  expect(over).not.toHaveBeenCalled();
  expect(press).not.toHaveBeenCalled();
});

import { describe, expect, test } from "vitest";
import { markKey, stepKey, walkTo } from "./steps";

const event = (key: string, more: object = {}) =>
  ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, defaultPrevented: false, target: null, ...more }) as unknown as KeyboardEvent;
/** What has the focus. It knows only the one question that gets asked. */
const on = (...selectors: string[]) => ({ closest: (asked: string) => (selectors.some((one) => asked.split(", ").includes(one)) ? {} : null) });

describe("the arrow keys", () => {
  test("go through the steps, and back to the whole way", () => {
    const walk = (keys: number[]) => keys.reduce<(number | null)[]>((all, by) => [...all, walkTo(all[all.length - 1], by, 3)], [null]);
    expect(walk([1, 1, 1, 1])).toEqual([null, 0, 1, 2, 2]);
    expect(walk([1, 1, -1, -1, -1])).toEqual([null, 0, 1, 0, null, null]);
  });

  const press = (key: string, more: object = {}) => stepKey(event(key, more));

  test("mean the next step and the one before", () => {
    expect(["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Enter", "a"].map((key) => press(key))).toEqual([1, -1, 0, 0, 0, 0]);
  });

  test("with another key they belong to the browser, and with Shift they turn the floor", () => {
    for (const key of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) expect(press("ArrowLeft", { [key]: true }), key).toBe(0);
  });

  test("where someone types or picks something, they do what they always do there", () => {
    expect(press("ArrowRight", { target: on("textarea") })).toBe(0);
    expect(press("ArrowRight", { target: on("button") })).toBe(1);
    expect(press("ArrowRight", { defaultPrevented: true })).toBe(0);
  });
});

describe("the keys for someone who says where they are", () => {
  test("arrows move the mark, and Enter means here", () => {
    const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " ", "a"];
    expect(keys.map((key) => markKey(event(key)))).toEqual(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", null, null]);
    expect(markKey(event("ArrowUp", { shiftKey: true }))).toBe(null); // That turns the floor.
  });

  test("Enter on a button or a link still presses that one", () => {
    for (const one of ["button", "a", "summary"]) {
      expect(markKey(event("Enter", { target: on(one) })), one).toBe(null);
      expect(markKey(event("ArrowUp", { target: on(one) })), one).toBe("ArrowUp");
    }
    expect(markKey(event("Enter", { target: on("dialog") }))).toBe(null);
    expect(markKey(event("Enter", { target: on() }))).toBe("Enter");
  });

  test("on a switch Enter still means here, because a switch is for the space bar", () => {
    const isSwitch = { closest: (asked: string) => (asked.split(", ").some((one) => ["input", "label", "input[type=checkbox]"].includes(one)) ? {} : null) };
    expect(markKey(event("Enter", { target: isSwitch }))).toBe("Enter");
    expect(markKey(event("ArrowUp", { target: isSwitch }))).toBe("ArrowUp");
  });
});

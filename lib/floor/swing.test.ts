import { describe, expect, it } from "vitest";
import { distance } from "./geometry";
import { swingOf, swingOut } from "./swing";

const round = ({ x, y }: { x: number; y: number }) => ({ x: Math.round(x * 100) / 100 + 0, y: Math.round(y * 100) / 100 + 0 });

describe("how a plan draws an open door", () => {
  // The wall runs to the right, the hallway is on its right, so below it. The room is above.
  const door = { at: { x: 10, y: 5 }, angle: 0, width: 2, isPrinted: false };

  it("hangs at one end of the opening and stands open into the room", () => {
    expect(swingOf(door).leaf.map(round)).toEqual([{ x: 9, y: 5 }, { x: 9, y: 3 }]);
  });
  it("swings through a quarter circle, from closed to open", () => {
    const { leaf, arc } = swingOf(door);
    expect(round(arc[0])).toEqual({ x: 11, y: 5 });
    expect(round(arc.at(-1)!)).toEqual({ x: 9, y: 3 });
    for (const point of arc) expect(distance(point, leaf[0])).toBeCloseTo(2);
  });
  it("turns with the wall", () => {
    // The wall runs down, so the hallway is on the left and the room on the right.
    expect(swingOf({ ...door, angle: Math.PI / 2 }).leaf.map(round)).toEqual([{ x: 10, y: 4 }, { x: 12, y: 4 }]);
  });
  it("hangs where it opens against the nearest wall", () => {
    const wallAt = (x: number) => ({ a: { x, y: 5 }, b: { x, y: -5 } });
    expect(round(swingOf(door, [wallAt(8), wallAt(14)]).leaf[0])).toEqual({ x: 9, y: 5 });
    const { leaf, arc } = swingOf(door, [wallAt(4), wallAt(11.5)]);
    expect(leaf.map(round)).toEqual([{ x: 11, y: 5 }, { x: 11, y: 3 }]);
    expect([round(arc[0]), round(arc.at(-1)!)]).toEqual([{ x: 9, y: 5 }, { x: 11, y: 3 }]);
  });
  it("never swings through the hallway, whichever side it hangs on", () => {
    const wallAt = (x: number) => ({ a: { x, y: 5 }, b: { x, y: -5 } });
    for (const walls of [[], [wallAt(11.5)]]) {
      const { arc } = swingOf(door, walls);
      for (const { y } of arc) expect(y).toBeLessThanOrEqual(5.001);
      const length = arc.slice(1).reduce((sum, point, i) => sum + distance(point, arc[i]), 0);
      expect(length).toBeCloseTo(Math.PI, 1); // A quarter of a circle with a radius of 2.
    }
  });
  it("opens an exit to the outside, hinged on the right", () => {
    // You walk out to the left. So your right hand is at the top.
    const { leaf, arc } = swingOut({ at: { x: 0, y: 5 }, angle: Math.PI, width: 2 });
    expect(leaf.map(round)).toEqual([{ x: 0, y: 4 }, { x: -2, y: 4 }]);
    expect(round(arc[0])).toEqual({ x: 0, y: 6 });
    expect(round(arc.at(-1)!)).toEqual({ x: -2, y: 4 });
  });
});

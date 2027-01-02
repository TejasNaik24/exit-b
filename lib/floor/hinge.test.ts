import { expect, it } from "vitest";
import { hingeOf } from "./hinge";

it("hangs an exit on the right, seen by someone walking out", () => {
  // You walk out to the left. So your right hand is at the top.
  const left = hingeOf({ at: { x: 0, y: 5 }, angle: Math.PI, width: 2 });
  expect(left.x).toBeCloseTo(0);
  expect(left.y).toBeCloseTo(4);
  // You walk out downward. So your right hand is on the left.
  const down = hingeOf({ at: { x: 0, y: 5 }, angle: Math.PI / 2, width: 2 });
  expect(down.x).toBeCloseTo(-1);
  expect(down.y).toBeCloseTo(5);
});

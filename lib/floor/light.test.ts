import { describe, expect, it } from "vitest";
import { lightFrom } from "./light";
import type { Floor } from "./types";

const floor = (exits: { id: string; x: number; y: number; angle: number }[]) => ({
  outline: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }],
  exits: exits.map(({ id, x, y, angle }) => ({ id, at: { x, y }, angle })),
}) as unknown as Floor;

describe("where the light comes from", () => {
  it("comes from where the exit is, seen from the middle of the building", () => {
    const here = floor([{ id: "left", x: 0, y: 30, angle: 0 }, { id: "below", x: 50, y: 60, angle: 0 }]);
    expect(Math.cos(lightFrom(here, "left"))).toBeCloseTo(-1);
    expect(lightFrom(here, "below")).toBeCloseTo(Math.PI / 2);
  });
  it("comes through the door if the exit is in the middle", () => {
    expect(lightFrom(floor([{ id: "stairs", x: 51, y: 30, angle: -1 }]), "stairs")).toBeCloseTo(-1);
  });
  it("comes from the top left without an exit, like on any drawing", () => {
    const angle = lightFrom(floor([]), null);
    expect([Math.sign(Math.cos(angle)), Math.sign(Math.sin(angle))]).toEqual([-1, -1]);
  });
});

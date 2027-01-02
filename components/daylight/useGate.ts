import { beamFrom, doorOf, grow } from "@/lib/daylight/beam";
import type { Lamp, Order } from "./Wall";
import { useBoxes, usePixel } from "./useBoxes";

const AIR = 26; // Around the words, in pixels of the drawing.
/** For <Wall>. There's only one light, and nothing was on before it. */
export const GATE_ORDER: Order = { now: "gate", before: "nothing" };

/** A large open door on the wall, and the words that stand in its light: the element of `holdWords`, or each part of it with data-box. */
export function useGate(isOpen: boolean) {
  const p = usePixel() ?? 1;
  const [[gate], holdGate] = useBoxes();
  const [words, holdWords] = useBoxes();
  const lit = words.map((place) => grow(place, AIR * p));
  const lamps: Lamp[] = [{ name: "gate", beam: gate && lit.length > 0 ? beamFrom(doorOf(gate, lit), lit, p) : null, isOpen }];
  return { holdGate, holdWords, lamps };
}

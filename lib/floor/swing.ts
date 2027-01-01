import { distance, fromLine, mix } from "./geometry";
import type { FloorDoor, FloorExit, Wall, XY } from "./types";

// On a floor plan, a door is a line and a quarter circle: where it stands when it's open, and the way it swings.

export type Swing = {
  /** From the hinge to the handle. */
  leaf: [XY, XY];
  /** The way of the handle, from closed to open. */
  arc: XY[];
};

const STEPS = 12;

/** A door to a room opens into the room, against the wall that's closer. */
export function swingOf({ at, angle, width }: FloorDoor, walls: Wall[] = []): Swing {
  const [left, right] = [angle, angle + Math.PI].map((closed) => swing(at, closed, angle - Math.PI / 2, width));
  const room = ({ leaf: [hinge, handle] }: Swing) => {
    const middle = mix(hinge, handle, 0.6);
    return Math.min(...walls.map((wall) => {
      const { along, right: aside } = fromLine(middle, wall);
      return Math.hypot(aside, Math.max(0, -along, along - distance(wall.a, wall.b)));
    }));
  };
  return room(right) < room(left) - 0.05 ? right : left;
}

/** An exit opens to the outside. It hangs on the right, seen by someone walking out. */
export const swingOut = ({ at, angle, width }: Pick<FloorExit, "at" | "angle" | "width">): Swing => swing(at, angle - Math.PI / 2, angle, width);

function swing(at: XY, closed: number, open: number, width: number): Swing {
  const from = (p: XY, angle: number, far: number): XY => ({ x: p.x + Math.cos(angle) * far, y: p.y + Math.sin(angle) * far });
  const hinge = from(at, closed, -width / 2);
  const sweep = Math.sin(open - closed) * (Math.PI / 2); // The short way around. The two are always at a right angle.
  return {
    leaf: [hinge, from(hinge, open, width)],
    arc: Array.from({ length: STEPS + 1 }, (_, i) => from(hinge, closed + (sweep * i) / STEPS, width)),
  };
}

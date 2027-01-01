import type { CSSProperties, ReactNode } from "react";
import type { Rect, XY } from "@/lib/floor/types";
import { type Beam, cornersOf, styleOf } from "@/lib/daylight/beam";

/** A door that light comes through. It opens and closes, and the rest of the wall stays in the shade. */
export type Lamp = { name: string; beam: Beam | null; isOpen: boolean; /** It stays inside this shape. */ within?: XY[] };
/** Which lamp is on, and which one was on before it. */
export type Order = { now: string; before?: string };

/** Light on the photo, with exactly this shape. It opens from a slit: where the shape is when it's closed. Far from its door, its edges are soft. */
export type Spot = { shape: XY[]; slit: XY[]; isOpen: boolean };

const polygon = (points: XY[]) => `polygon(${points.map(({ x, y }) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(", ")})`;

type Props = {
  lamps: Lamp[];
  order: Order;
  spot?: Spot | null;
  photo?: Rect | null;
  /** The photo is darker than the wall. */
  isDim?: boolean;
  /** More light, like the strip that moves while Gemini thinks. */
  children?: ReactNode;
};

/** The shade on the wall and on what hangs there. What's in the light keeps its own color. */
export function Wall({ lamps, order, spot, photo, isDim, children }: Props) {
  return (
    <div className="shade" aria-hidden>
      {photo && <div className="dim" data-on={isDim || undefined} style={{ left: photo.x, top: photo.y, width: photo.width, height: photo.height }} />}
      <Beams lamps={lamps} order={order} />
      {children}
      {photo && spot && (
        <div className="around" style={{ clipPath: polygon(cornersOf(photo)) }}>
          <div className="spot" data-open={spot.isOpen || undefined} style={{ "--shape": polygon(spot.shape), "--slit": polygon(spot.slit) } as CSSProperties} />
        </div>
      )}
    </div>
  );
}

/** Right at its door, light is so strong that it lies on the building too. The same beams once more, in front of it, but only as far as that. It would change the colors of the photo, so there it's gone. */
export const Spill = ({ lamps, order, isGone }: { lamps: Lamp[]; order: Order; isGone: boolean }) => (
  <div className="spill" data-gone={isGone || undefined} aria-hidden><Beams lamps={lamps} order={order} /></div>
);

/**
 * When one goes out and the other comes on depends on which was on before. Each one knows that itself, and doesn't look for it on the page around it:
 * the browser can work out a beam's styles while React is still changing that page, and then it would start at once.
 */
export const Beams = ({ lamps, order: { now, before } }: { lamps: Lamp[]; order: Order }) =>
  lamps.map(({ name, beam, isOpen, within }) => beam && <div key={name} className="beam" data-lamp={name} data-open={isOpen || undefined} data-now={now} data-before={before} style={{ ...styleOf(beam), ...(within && { clipPath: polygon(within) }) }} />);

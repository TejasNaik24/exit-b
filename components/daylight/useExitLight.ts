import { type CSSProperties, type RefObject, useMemo, useRef, useState } from "react";
import { awayFrom, type Beam, beamFrom, degrees, type Door, doorOf, nearest, onScreen, styleOf } from "@/lib/daylight/beam";
import type { Rect } from "@/lib/floor/types";
import type { Lamp, Order } from "./Wall";

const EXITS = ["a", "b"] as const;
export type ExitName = (typeof EXITS)[number];

type Props = {
  page: RefObject<HTMLElement | null>;
  /** What the light of each exit is for. The first place is what matters most. Empty while that isn't known. */
  places: Record<ExitName, Rect[]>;
  /** One pixel of the drawing. */
  p: number;
  /** The exit that is open. null: none. */
  now: ExitName | null;
  /** Where the big button is, and what's along the bottom. Their shadows fall away from the door. */
  mid: Rect;
  low: Rect;
  /** What hangs up on the wall. */
  high?: Rect;
  /** Which way the light runs in the building, in floor directions, and how far that one is tipped. */
  flow: number;
  tilt: number;
  /** People have turned the floor, so its doorways move with it. */
  isTurned?: boolean;
  /** Its room stays still while the page scrolls. So places are counted from the corner of the window. */
  isStill?: boolean;
};

/**
 * All light comes out of the doorways you see. They're part of the floor, so after every picture of it we look where they are.
 * While someone turns it, that goes straight into the styles, because React would be too slow.
 */
export function useExitLight({ page, places, p, now, mid, low, high, flow, tilt, isTurned = false, isStill = false }: Props) {
  const [doorways, setDoorways] = useState<Partial<Record<ExitName, Rect>>>({});
  const isMoved = useRef(false); // The styles say something else than React knows.
  const lights = useMemo(() => Object.fromEntries(EXITS.map((name) => {
    const doorway = doorways[name];
    if (!doorway || places[name].length === 0) return [name, null];
    const door = doorOf(doorway, places[name]);
    return [name, { door, beam: beamFrom(door, places[name], p) }];
  })) as Record<ExitName, { door: Door; beam: Beam } | null>, [doorways, places, p]);

  const door = now && lights[now]?.door;
  const first = lights.a?.door;
  /** From Exit A to Exit B, every shadow turns the short way. */
  const turned = (place: Rect) => (door ? nearest(awayFrom(door, place), first ? awayFrom(first, place) : 0) : 0);
  const turns = { "--turn": degrees(turned(mid)), "--turn-low": degrees(turned(low)), ...(high && { "--turn-high": degrees(turned(high)) }), "--flow": degrees(onScreen(flow, tilt) + Math.PI) } as CSSProperties;

  /** For <Floor onCamera>. */
  const look = () => {
    const at = page.current;
    if (!at) return;
    const from = isStill ? { x: 0, y: 0 } : at.getBoundingClientRect();
    const seen = { ...doorways };
    for (const element of at.querySelectorAll<HTMLElement>("[data-sign][data-up] [data-door]")) {
      const { x, y, width, height } = element.querySelector(".doorway")!.getBoundingClientRect();
      seen[element.dataset.door === "A" ? "a" : "b"] = { x: x - from.x, y: y - from.y, width, height };
    }
    const isSame = EXITS.every((name) => JSON.stringify(seen[name]) === JSON.stringify(doorways[name]));
    if (isSame && !isMoved.current) return;
    if (!isTurned && !isSame) setDoorways(seen);
    isMoved.current = !isSame;
    for (const name of EXITS) {
      const doorway = seen[name];
      if (!doorway || places[name].length === 0) continue;
      const moved = doorOf(doorway, places[name]);
      for (const lamp of at.querySelectorAll<HTMLElement>(`[data-lamp="${name}"]`)) put(lamp, styleOf(beamFrom(moved, places[name], p)));
      if (name === now) put(at, { "--turn": degrees(nearest(awayFrom(moved, mid), turned(mid))), "--turn-low": degrees(nearest(awayFrom(moved, low), turned(low))) });
    }
  };
  return { beams: { a: lights.a?.beam ?? null, b: lights.b?.beam ?? null }, turns, look };
}

/** The lamps of both exits. `isOn`: whether any light is on at all. */
export const exitLamps = (beams: Record<ExitName, Beam | null>, now: ExitName | null): Lamp[] => EXITS.map((name) => ({ name, beam: beams[name], isOpen: now === name }));

/** Which light was on before this one. It has to go out first. */
export function useOrder(now: string): Order {
  const [order, setOrder] = useState<Order>({ now });
  if (order.now === now) return order;
  const next = { now, before: order.now };
  setOrder(next);
  return next;
}

const put = (element: HTMLElement, style: object) => Object.entries(style).forEach(([key, value]) => element.style.setProperty(key, value));

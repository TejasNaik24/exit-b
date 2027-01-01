"use client";

import { createContext, type ReactNode, use, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createTheater, type Theater } from "@/lib/scene/theater";

const TheaterContext = createContext<Theater | null>(null);

/** Holds the one 3D picture behind everything. Pages take it with `useTheater`. */
export function FloorTheater({ children }: { children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [theater] = useState(createTheater);
  useLayoutEffect(() => theater.open(host.current!), [theater]);
  return (
    <TheaterContext value={theater}>
      <div ref={host} aria-hidden className="pointer-events-none fixed inset-0 h-lvh" />
      {children}
    </TheaterContext>
  );
}

/** Whether the floor is only a plan here, because this browser can't show it in 3D. */
export function useIsFlat(): boolean {
  const theater = useTheater();
  return useSyncExternalStore(theater.subscribe, () => theater.state() === "flat", () => false);
}

export function useTheater(): Theater {
  const theater = use(TheaterContext);
  if (!theater) throw new Error("useTheater needs a FloorTheater around it");
  return theater;
}

"use client";

import { useEffect, useEffectEvent } from "react";

const OTHERS = "a, button, input, label, select, summary, textarea, [tabindex]"; // A click or a key on one of these belongs to it.

/** A click or a tap anywhere, Enter or Space goes straight to the floor, for people who don't want to watch. */
export function useSkip(isOn: boolean, skip: () => void) {
  const press = useEffectEvent((event: MouseEvent | KeyboardEvent) => {
    if ((event.target as Element).closest?.(OTHERS)) return;
    if (event instanceof KeyboardEvent && (event.repeat || (event.key !== "Enter" && event.key !== " "))) return;
    event.preventDefault(); // Space would scroll the page.
    skip();
  });
  useEffect(() => {
    if (!isOn) return;
    const listen = (event: MouseEvent | KeyboardEvent) => press(event);
    addEventListener("click", listen);
    addEventListener("keydown", listen);
    return () => {
      removeEventListener("click", listen);
      removeEventListener("keydown", listen);
    };
  }, [isOn]);
}

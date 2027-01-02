import { type RefCallback, useCallback, useState, useSyncExternalStore } from "react";
import { pixelOf } from "@/lib/daylight/beam";
import type { Rect } from "@/lib/floor/types";

/** Where an element is on its page, or in the part of it that stays still while it scrolls. Or where each part of the element is that's marked with data-box. That stays known after the element is gone, so its light can close. */
export function useBoxes(): [Rect[], RefCallback<HTMLElement>] {
  const [boxes, setBoxes] = useState<Rect[]>([]);
  const hold = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const page = element.closest(".frame, .room, .page")!;
    const marked = [...element.querySelectorAll("[data-box]")];
    const parts = marked.length > 0 ? marked : [element];
    const measure = () => {
      const from = page.getBoundingClientRect(); // The page can have moved, because someone has scrolled.
      const next = parts.map((part): Rect => {
        const { x, y, width, height } = part.getBoundingClientRect();
        return { x: x - from.x, y: y - from.y, width, height };
      }).filter(({ width }) => width > 0); // What a phone or a computer doesn't show has no place.
      if (next.length > 0) setBoxes((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    const watcher = new ResizeObserver(measure);
    for (const part of parts) watcher.observe(part);
    addEventListener("resize", measure);
    return () => {
      watcher.disconnect();
      removeEventListener("resize", measure);
    };
  }, []);
  return [boxes, hold];
}

const onResize = (run: () => void) => {
  addEventListener("resize", run);
  return () => removeEventListener("resize", run);
};

/** One pixel of the drawing. null while the server draws the page, because only the browser knows its size. */
export const usePixel = () => useSyncExternalStore(onResize, () => pixelOf({ width: innerWidth, height: innerHeight }), () => null);

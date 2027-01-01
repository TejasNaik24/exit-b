import { useCallback, useEffect, useRef, useState } from "react";
import { placeIn, storyAt } from "@/lib/motion/story";

/**
 * The story on the landing page follows the scroll position, both ways. Put `text(i)` as the `ref` on each text beside the floor.
 * The one in the middle of the window decides. The first four are the story, and the floor still stands for those after them.
 * With reduced motion it goes from one finished picture to the next.
 */
export function useStory() {
  const texts = useRef<(HTMLElement | null)[]>([]);
  const [{ beat, found }, setStory] = useState({ beat: 0, found: 0 });

  const look = useCallback(() => {
    const middles = texts.current.flatMap((text) => {
      if (!text) return [];
      const { y, height } = text.getBoundingClientRect();
      return [y + height / 2];
    });
    const place = placeIn(middles, innerHeight / 2);
    return storyAt(matchMedia("(prefers-reduced-motion: reduce)").matches ? Math.round(place) : place);
  }, []);

  useEffect(() => {
    const update = () => {
      const { beat, found } = look();
      setStory((now) => (now.beat === beat && now.found === found ? now : { beat, found }));
    };
    update();
    const ending = new AbortController();
    addEventListener("scroll", update, { passive: true, signal: ending.signal });
    addEventListener("resize", update, { signal: ending.signal });
    return () => ending.abort();
  }, [look]);

  const text = useCallback((i: number) => (element: HTMLElement | null) => {
    texts.current[i] = element;
  }, []);
  /** For <Floor>. It asks for every picture, so the page doesn't have to render for each one. */
  const follow = useCallback(() => look().ms, [look]);
  return { beat, found, text, follow };
}

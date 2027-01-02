import { useEffect, useState } from "react";

/**
 * Whether the page has been scrolled so far that the upper edge of an element is above this line: 1 is the bottom of the window,
 * 0 its top, where the element covers what stays still behind it. 1.2 is a little before it comes into view. Also once it's above the window.
 */
export function useIsReached(element: Element | null, line = 1): boolean {
  const [isReached, setIsReached] = useState(false);
  useEffect(() => {
    if (!element) return;
    // Something far above the window counts too. So it's the same for someone who comes back up from below.
    const rootMargin = `1000000px 0px ${(line - 1) * 100}%`;
    const watcher = new IntersectionObserver(([{ isIntersecting }]) => setIsReached(isIntersecting), { rootMargin });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [element, line]);
  return isReached;
}

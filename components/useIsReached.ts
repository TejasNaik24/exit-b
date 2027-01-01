import { useEffect, useState } from "react";

/**
 * Whether the page has been scrolled so far that an element comes into view from below. With "top", so far that its
 * upper edge is at the top of the window, so it covers what stays still behind it. Also once it's above that.
 */
export function useIsReached(element: Element | null, edge: "bottom" | "top" = "bottom"): boolean {
  const [isReached, setIsReached] = useState(false);
  useEffect(() => {
    if (!element) return;
    // Something far above the window counts too. So it's the same for someone who comes back up from below.
    const rootMargin = `1000000px 0px ${edge === "top" ? "-100%" : "0px"}`;
    const watcher = new IntersectionObserver(([{ isIntersecting }]) => setIsReached(isIntersecting), { rootMargin });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [element, edge]);
  return isReached;
}

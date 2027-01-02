import { useEffect, useState } from "react";
import { FIRST_WAY, ONE_WAY } from "@/lib/daylight/beam";

/** How long the strip of light has been moving over the photo, for every picture while it does. With reduced motion it has passed already, and rests in the middle. */
export function useSweep(began: number, isOn: boolean): number {
  const [ms, setMs] = useState(() => performance.now() - began);
  useEffect(() => {
    if (!isOn) return;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = requestAnimationFrame(function next() {
      setMs(isStill ? FIRST_WAY + ONE_WAY / 2 : performance.now() - began);
      if (!isStill) frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [began, isOn]);
  return ms;
}

"use client";

import { useEffect, useState } from "react";
import type { Says } from "@/lib/motion/ways";

const READ_MS = 2500; // Long enough to read the way out first.

/**
 * The first screen shows by itself what Exit B is for: a moment after the way out is up, it gets blocked, and there's another one.
 * It happens once. With reduced motion it's like that right away. Spread `floor` on <Floor>, and take the words from `says`.
 */
export function useFirstFlip(isDone = false) {
  const [isBuilt, setIsBuilt] = useState(false);
  const [isBlocked, setIsBlocked] = useState(isDone);
  const [says, onSays] = useState<Says>({ isBlocked: isDone, noStairs: false, isClosed: isDone });
  useEffect(() => {
    if (!isBuilt) return;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setIsBlocked(true), isStill ? 0 : READ_MS);
    return () => clearTimeout(timer);
  }, [isBuilt]);
  return {
    says,
    floor: { isBlocked, onSays, onBuilt: () => setIsBuilt(true) },
    again() {
      setIsBuilt(false);
      setIsBlocked(false);
      onSays({ isBlocked: false, noStairs: false, isClosed: false });
    },
  };
}

"use client";

import { type FocusEvent, useEffect, useState } from "react";
import type { Says } from "@/lib/motion/ways";
import { blockWords } from "@/lib/words";

const READ_MS = 2500; // Long enough to read the way out first.
const PRESS_MS = 260; // So long the button stays down, like under a finger.

/**
 * The first screen shows by itself what Exit B is for: a moment after the way out is up, the button that blocks it gets pressed,
 * and there's another one. That happens once, only while the floor is seen, and not if someone was faster. Then the button is theirs.
 * With reduced motion it's like that right away. Spread `floor` on <Floor>, take the words from `says`, and show the button once
 * it `isBuilt`.
 */
export function useFirstFlip(isDone = false, isSeen = true) {
  const [isBuilt, setIsBuilt] = useState(isDone);
  const [isBlocked, setIsBlocked] = useState(isDone);
  const [isDown, setIsDown] = useState(false);
  const [pressedBy, setPressedBy] = useState<"itself" | "someone" | null>(isDone ? "itself" : null);
  /** Someone is about to press it. If it pressed itself now, their click would undo it. */
  const [isNear, setIsNear] = useState(false);
  const [says, onSays] = useState<Says>({ isBlocked: isDone, noStairs: false, isClosed: isDone });
  const isNext = isBuilt && isSeen && pressedBy === null && !isNear;
  useEffect(() => {
    if (!isNext) return;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const down = setTimeout(() => setIsDown(true), isStill ? 0 : READ_MS - PRESS_MS);
    const up = setTimeout(() => {
      setIsBlocked(true);
      setPressedBy("itself");
    }, isStill ? 0 : READ_MS);
    return () => {
      clearTimeout(down);
      clearTimeout(up);
      setIsDown(false);
    };
  }, [isNext]);
  // Someone who leaves the page and comes back hasn't pressed anything yet.
  useEffect(() => () => setPressedBy((now) => now && "itself"), []);
  return {
    says,
    isBuilt,
    isBlocked,
    /** A screen reader only says what comes from a press of its own. */
    isTheirs: pressedBy === "someone",
    button: {
      children: blockWords(isBlocked),
      "data-down": isDown || undefined,
      onClick() {
        setPressedBy("someone");
        setIsBlocked(!isBlocked);
      },
      onPointerMove: () => setIsNear(true),
      onPointerLeave: () => setIsNear(false),
      onFocus: ({ target }: FocusEvent) => setIsNear(target.matches(":focus-visible")),
      onBlur: () => setIsNear(false),
    },
    floor: { isBlocked, onSays, onBuilt: () => setIsBuilt(true) },
    again() {
      setIsBuilt(false);
      setIsBlocked(false);
      setPressedBy(null);
      onSays({ isBlocked: false, noStairs: false, isClosed: false });
    },
  };
}

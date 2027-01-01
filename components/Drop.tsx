"use client";

import { createContext, type ReactNode, use, useEffect, useEffectEvent, useState } from "react";
import { catchDrops } from "@/lib/photo/catch";
import { useOpenPhoto, useSession } from "./MapSession";

const IsOver = createContext(false);

/** A photo can be dropped anywhere, on every page. */
export function Drop({ children }: { children: ReactNode }) {
  const { setProblem } = useSession();
  const [isOver, setIsOver] = useState(false);
  const open = useEffectEvent(useOpenPhoto());
  useEffect(() => catchDrops({ onOver: setIsOver, onPhoto: (photo) => open(photo), onProblem: setProblem }), [setProblem]);
  return <IsOver value={isOver}>{children}</IsOver>;
}

/** Whether something that could be a photo is being dragged over the page right now. */
export const useIsOver = () => use(IsOver);

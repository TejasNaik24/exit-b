import { useEffect, useEffectEvent, useState } from "react";
import { catchPhotos } from "@/lib/photo/catch";
import { useSession } from "./MapSession";

/** Photos that are dropped anywhere on the page, or pasted. Says whether one is over the page right now. */
export function useCaughtPhotos(onPhoto: (photo: Blob) => void): boolean {
  const { setProblem } = useSession();
  const [isOver, setIsOver] = useState(false);
  const open = useEffectEvent(onPhoto);
  useEffect(() => catchPhotos({ onOver: setIsOver, onPhoto: (photo) => open(photo), onProblem: setProblem }), [setProblem]);
  return isOver;
}

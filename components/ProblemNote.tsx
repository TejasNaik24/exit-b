"use client";

import { photoProblem } from "@/lib/words";
import { Quiet } from "./daylight/parts";
import { useOpenMap, useSession } from "./MapSession";

/** Why a photo or a sample didn't open, right where someone tried it. */
export function ProblemText() {
  const { problem } = useOpenMap();
  if (!problem) return null;
  const { title, text } = photoProblem(problem);
  return (
    <div role="alert" className="problem">
      <p><b>{title}</b></p>
      <p>{text}</p>
    </div>
  );
}

/** The same over the page, because a photo can be dropped anywhere. An open dialog shows it itself. */
export function ProblemNote() {
  const session = useSession();
  const { problem } = useOpenMap();
  if (!problem) return null;
  return (
    <div className="notice [html:has(dialog:modal)_&]:hidden">
      <ProblemText />
      <Quiet onClick={() => session.setProblem(null)}>Close</Quiet>
    </div>
  );
}

"use client";

import { photoProblem } from "@/lib/words";
import { useOpenMap, useSession } from "./MapSession";

/** Why a photo or a sample didn't open, right where someone tried it. */
export function ProblemText() {
  const { problem } = useOpenMap();
  if (!problem) return null;
  const { title, text } = photoProblem(problem);
  return (
    <div role="alert">
      <p className="text-2xl">{title}</p>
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
    <div className="fixed inset-x-6 bottom-6 z-20 border bg-white p-4 [html:has(dialog:modal)_&]:hidden">
      <ProblemText />
      <button className="min-h-11 border px-4 py-2 text-left" onClick={() => session.setProblem(null)}>Close</button>
    </div>
  );
}

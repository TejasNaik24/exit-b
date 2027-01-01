"use client";

import { useOpenMap, useSession } from "@/components/MapSession";
import { photoProblem } from "@/lib/words";

/** Why a photo or a sample didn't open. Both pages need it, because people can drop a photo anywhere. */
export function ProblemNote() {
  const session = useSession();
  const { problem } = useOpenMap();
  if (!problem) return null;
  const { title, text } = photoProblem(problem);
  return (
    <div role="alert" className="fixed inset-x-6 bottom-6 z-20 border bg-white p-4">
      <p className="text-2xl">{title}</p>
      <p>{text}</p>
      <button className="min-h-11 border px-4 py-2 text-left" onClick={() => session.setProblem(null)}>Close</button>
    </div>
  );
}

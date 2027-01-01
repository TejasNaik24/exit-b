"use client";

import { NOTICES } from "@/lib/words";
import { useIsOver } from "./Drop";

/** While a photo is dragged over the page. An open dialog says it itself. */
export function DropNote() {
  if (!useIsOver()) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-30 grid place-content-center gap-3 bg-white/90 p-6 text-center [html:has(dialog:modal)_&]:hidden">
      <p className="text-4xl">Drop it anywhere</p>
      <p>{NOTICES.photo}</p>
    </div>
  );
}

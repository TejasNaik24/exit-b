"use client";

import { NOTICES } from "@/lib/words";
import { useIsOver } from "./Drop";

/** While a photo is dragged over the page, the shade lifts from all of it. An open dialog says it itself. */
export function DropNote() {
  if (!useIsOver()) return null;
  return (
    <div className="all-light [html:has(dialog:modal)_&]:hidden">
      <p className="taking">Drop it anywhere</p>
      <p>{NOTICES.photo}</p>
    </div>
  );
}

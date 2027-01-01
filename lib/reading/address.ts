import type { SampleId } from "../samples";
import { isAsking, type SessionState } from "./session";

// A sample has its own address, /map?sample=hotel. Someone's own photo doesn't, because it never leaves their browser.

/** What to do when the address of /map changes: open the sample it names, close the one that's open, or stay with a live reading. */
export function arrive(asked: SampleId | null, state: SessionState): "open" | "close" | "stay" | null {
  const opened = state.map?.sample?.id ?? null;
  if (asked === opened) return null;
  if (asked) return isAsking(state) ? "stay" : "open";
  return state.isTaking ? null : "close";
}

export const addressOf = ({ map }: SessionState) => (map?.sample ? `/map?sample=${map.sample.id}` : "/map");

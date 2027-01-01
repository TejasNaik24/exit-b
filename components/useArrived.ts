import { useEffect, useState } from "react";
import { countsOf, nextChange } from "@/lib/reading/found";
import type { OpenMap } from "@/lib/reading/session";

/** What can be seen of a reading right now, and how long it has taken. It renders only when there's something new. Give it a new `key` for each map. */
export function useArrived({ began, reading }: Pick<OpenMap, "began" | "reading">) {
  const [now, setNow] = useState(() => performance.now() - began);
  useEffect(() => {
    const at = nextChange(reading, now);
    if (at === null) return;
    const timer = setTimeout(() => setNow(performance.now() - began), Math.max(0, began + at - performance.now()));
    return () => clearTimeout(timer);
  }, [began, reading, now]);
  const parts = reading.parts.filter(({ at }) => at <= now);
  return { now, parts, counts: countsOf(parts) };
}

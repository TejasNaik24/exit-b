import { useLayoutEffect } from "react";

/** Keeps the 3D picture out of a part of the page: app/(floor)/map/map.css. It lies behind every page, so the one that's open says it. */
export function useCut(name: string | null) {
  useLayoutEffect(() => {
    if (!name) return;
    document.body.dataset.cut = name;
    return () => { delete document.body.dataset.cut; };
  }, [name]);
}

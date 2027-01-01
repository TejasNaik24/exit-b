import { useEffect, useState } from "react";
import type { PaperLight } from "@/lib/floor/types";
import { type Plan, planOf } from "@/lib/motion/ways";
import { findSample, loadPhoto, loadPicture, loadReading, type SampleId } from "@/lib/samples";

export type SampleFloor = { id: SampleId; plan: Plan; photo: ImageBitmap; light: PaperLight };

const loaded = new Map<SampleId, Promise<SampleFloor>>();

function load(id: SampleId): Promise<SampleFloor> {
  const known = loaded.get(id);
  if (known) return known;
  const loading = Promise.all([loadReading(id), loadPicture(id), loadPhoto(id).then((file) => createImageBitmap(file))]).then(
    ([sign, picture, photo]) => ({ id, plan: planOf({ sign, size: findSample(id)!.photo, picture }), photo, light: picture.light }),
  );
  loaded.set(id, loading);
  loading.catch(() => loaded.delete(id)); // So the next visit tries again.
  return loading;
}

/** The floor of a sample, for the landing page. null until it's there. If it never comes, the page still has the photo and the words. */
export function useSampleFloor(id: SampleId): SampleFloor | null {
  const [floor, setFloor] = useState<SampleFloor | null>(null);
  useEffect(() => {
    let isHere = true;
    load(id).then((floor) => isHere && setFloor(floor), () => {});
    return () => {
      isHere = false;
    };
  }, [id]);
  return floor?.id === id ? floor : null;
}

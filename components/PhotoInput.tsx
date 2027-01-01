import type { ReactNode } from "react";

const RING = "has-focus-visible:outline-2 has-focus-visible:outline-offset-2"; // The input itself can't be seen, so the label shows the focus.

/** Lets someone choose a photo. On a phone, `isCamera` opens the camera right away. */
export function PhotoInput({ onPhoto, isCamera = false, className = "", children }: { onPhoto(photo: Blob): void; isCamera?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={`${RING} ${className}`}>
      {children}
      <input type="file" accept="image/*" capture={isCamera ? "environment" : undefined} className="sr-only" onChange={({ target }) => {
        if (target.files?.[0]) onPhoto(target.files[0]);
        target.value = ""; // So the same file can be picked again.
      }} />
    </label>
  );
}

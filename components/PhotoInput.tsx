import type { ReactNode } from "react";

/** Lets someone choose a photo. On a phone, `isCamera` opens the camera right away. */
export function PhotoInput({ onPhoto, isCamera = false, className = "", children }: { onPhoto(photo: Blob): void; isCamera?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={className}>
      {children}
      <input type="file" accept="image/*" capture={isCamera ? "environment" : undefined} className="sr-only" onChange={({ target }) => {
        if (target.files?.[0]) onPhoto(target.files[0]);
        target.value = ""; // So the same file can be picked again.
      }} />
    </label>
  );
}

"use client";

import { type ReactNode, useState } from "react";
import { Dialog } from "./Dialog";
import { useOpenPhoto, useSession } from "./MapSession";
import { PhotoInput } from "./PhotoInput";
import { WaysIn } from "./WaysIn";

/** On a phone it opens the camera right away. On a computer it opens a dialog with all ways to get a map in. */
export function TakePhoto({ className = "", children }: { className?: string; children: ReactNode }) {
  const { setProblem } = useSession();
  const openPhoto = useOpenPhoto();
  const [isOpen, setIsOpen] = useState(false);
  const show = (next: boolean) => {
    setProblem(null);
    setIsOpen(next);
  };
  return (
    <>
      <PhotoInput onPhoto={openPhoto} isCamera className={`${className} not-pointer-coarse:hidden`}>{children}</PhotoInput>
      <button className={`${className} pointer-coarse:hidden`} onClick={() => show(true)}>{children}</button>
      <Dialog isOpen={isOpen} onClose={() => show(false)} onGone={() => setIsOpen(false)} label="Open a map" className="m-auto w-full max-w-2xl border backdrop:bg-black/40">
        <div className="grid gap-5 p-6">
          <div className="flex items-center justify-between">
            <h1 className="text-3xl">Open a map</h1>
            <button className="min-h-11 border px-4 py-2" onClick={() => show(false)}>Close</button>
          </div>
          <WaysIn onPhoto={() => setIsOpen(false)} />
        </div>
      </Dialog>
    </>
  );
}

/** Next to it on a phone, where "Take a photo" is the camera. On a computer the dialog has this. */
export function ChoosePhoto({ className = "", children }: { className?: string; children: ReactNode }) {
  return <PhotoInput onPhoto={useOpenPhoto()} className={`${className} not-pointer-coarse:hidden`}>{children}</PhotoInput>;
}

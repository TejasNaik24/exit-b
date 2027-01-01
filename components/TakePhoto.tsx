"use client";

import { type ReactNode, useState } from "react";
import { Quiet } from "./daylight/parts";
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
      <button type="button" className={`${className} pointer-coarse:hidden`} onClick={() => show(true)}>{children}</button>
      <Dialog isOpen={isOpen} onClose={() => show(false)} onGone={() => setIsOpen(false)} label="Open a map" className="sheet">
        <div className="inside">
          <div className="title">
            <h1>Open a map</h1>
            <Quiet onClick={() => show(false)}>Close</Quiet>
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

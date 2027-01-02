"use client";

import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { catchPaste } from "@/lib/photo/catch";
import { phoneAddress } from "@/lib/qr";
import { NOTICES } from "@/lib/words";
import { useIsOver } from "./Drop";
import { useOpenPhoto, useSession } from "./MapSession";
import { PhotoInput } from "./PhotoInput";
import { ProblemText } from "./ProblemNote";
import { QrCode } from "./QrCode";
import { Samples } from "./Samples";

const never = () => () => {};

/** undefined while the server draws the page, because only the browser knows its address. */
function usePhoneAddress() {
  return useSyncExternalStore(never, () => phoneAddress(location), () => undefined);
}

/** All ways to get a map in. What's marked with data-box stands in the light, where there is one. */
export function WaysIn({ onPhoto }: { onPhoto?(): void }) {
  const { setProblem } = useSession();
  const openPhoto = useOpenPhoto();
  const isOver = useIsOver();
  const open = (photo: Blob) => {
    onPhoto?.();
    openPhoto(photo);
  };
  const paste = useEffectEvent(open);
  // Only here, because here it says what happens to a photo. Somewhere else, a wrong key could send a private picture to Google.
  useEffect(() => catchPaste({ onPhoto: (photo) => paste(photo), onProblem: setProblem }), [setProblem]);
  const phone = usePhoneAddress();
  return (
    <div className="ways-to">
      <div className="both">
        <section data-box className="with-photo">
          <p className="pointer-coarse:hidden">{isOver ? "Drop it anywhere" : "Drop a photo here, paste it, or choose one."}</p>
          <div className="pointer-coarse:hidden"><PhotoInput onPhoto={open} className="slab">Choose a photo</PhotoInput></div>
          <div className="help not-pointer-coarse:hidden">
            <PhotoInput onPhoto={open} isCamera className="slab">Take a photo</PhotoInput>
            <PhotoInput onPhoto={open} className="plate">Choose a photo</PhotoInput>
          </div>
          <ProblemText />
          <p className="notice-photo">{NOTICES.photo}</p>
        </section>
        <section data-box className="with-phone pointer-coarse:hidden">
          <h2>Use your phone</h2>
          {phone === null ? <p>Exit B only runs on this computer right now, so a phone can’t open it. Once it’s online, there’s a code to scan here.</p> : (
            <>
              <div className="code">{phone && <QrCode text={phone} label="QR code that opens Exit B on your phone" className="size-full" />}</div>
              <p>Scan this with its camera. Exit B opens there, and you can take the photo.</p>
            </>
          )}
        </section>
      </div>
      <section className="samples">
        <h2>No map nearby? Open one of these.</h2>
        <Samples />
      </section>
    </div>
  );
}

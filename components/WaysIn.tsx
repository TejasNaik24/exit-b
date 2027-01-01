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

// Everything works here, and nothing has a look yet. That comes with the direction that gets picked.

const button = "min-h-11 border px-4 py-2 text-left";

const never = () => () => {};

/** undefined while the server draws the page, because only the browser knows its address. */
function usePhoneAddress() {
  return useSyncExternalStore(never, () => phoneAddress(location), () => undefined);
}

/** All ways to get a map in. */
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
    <>
      <section className="grid gap-3 pointer-coarse:hidden">
        <p>{isOver ? "Drop it anywhere" : "Drop a photo here, paste it, or choose one."}</p>
        <PhotoInput onPhoto={open} className={button}>Choose a photo</PhotoInput>
      </section>
      <section className="grid gap-3 not-pointer-coarse:hidden">
        <PhotoInput onPhoto={open} isCamera className={button}>Take a photo</PhotoInput>
        <PhotoInput onPhoto={open} className={button}>Choose a photo</PhotoInput>
      </section>
      <ProblemText />
      <p>{NOTICES.photo}</p>
      <section className="grid gap-3 pointer-coarse:hidden">
        <h2 className="text-2xl">Use your phone</h2>
        {phone === null ? <p>Exit B only runs on this computer right now, so a phone can’t open it. Once it’s online, there’s a code to scan here.</p> : (
          <>
            <p>Scan this with its camera. Exit B opens there, and you can take the photo.</p>
            <div className="size-44">{phone && <QrCode text={phone} label="QR code that opens Exit B on your phone" className="size-full bg-white text-black" />}</div>
          </>
        )}
      </section>
      <section className="grid gap-3">
        <h2 className="text-2xl">Try a sample</h2>
        <Samples className={button} />
      </section>
    </>
  );
}

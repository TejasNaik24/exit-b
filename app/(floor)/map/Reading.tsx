import type { CSSProperties, RefCallback } from "react";
import { Found, Traced } from "@/components/daylight/Drawn";
import { Logo, Quiet } from "@/components/daylight/parts";
import { useSweep } from "@/components/daylight/useSweep";
import type { OnPhoto } from "@/components/PhotoBox";
import { PhotoBox } from "@/components/PhotoBox";
import type { useArrived } from "@/components/useArrived";
import type { useFloorScreen } from "@/components/useFloorScreen";
import { stripAt } from "@/lib/daylight/beam";
import type { Rect } from "@/lib/floor/types";
import type { OpenMap } from "@/lib/reading/session";
import { clock, countWords, doingWords, NOTICES, STEPS } from "@/lib/words";
import { Bottom } from "./Bottom";

type Props = {
  map: OpenMap;
  arrived: ReturnType<typeof useArrived>;
  screen: ReturnType<typeof useFloorScreen>;
  /** The photo, and the door that is ajar. Light comes out of one and falls on the other. */
  holdPhoto: RefCallback<HTMLElement>;
  holdDoor: RefCallback<HTMLElement>;
  photoAt: Rect | null;
  doorAt: Rect | null;
  isSlow: boolean;
  cancel(): void;
};

/** The photo hangs large in the shade. Under it, what Gemini is doing. Beside it, the three steps, with the light on the one you're in. */
export function Reading({ map, arrived: { now, parts, counts }, screen, holdPhoto, holdDoor, photoAt, doorAt, isSlow, cancel }: Props) {
  const { stage, sample, by, photo, reading, lines, began } = map;
  const isReading = stage === "reading";
  const isThinking = reading.step === "sending" || reading.step === "thinking";
  const found = countWords(counts).map((words) => words.join(" ")).join(", ");
  const shape = { "--ratio": photo.size.width / photo.size.height, "--cut": sample?.cut ?? 0 } as CSSProperties;
  return (
    <>
      <header className="header">
        <div className="name">
          <Logo />
          {sample && <p>{sample.name}</p>}
        </div>
        {by !== "live" && <p>Saved Gemini reading</p>}
        <Quiet onClick={cancel}>Cancel</Quiet>
      </header>
      <span ref={holdDoor} className="doorway ajar" data-open={!isReading ? "no" : parts.some(({ kind }) => kind === "map") ? "wide" : undefined} aria-hidden><i /></span>
      <ol className="three" style={shape}>
        {STEPS.map((text, i) => <li key={text} aria-current={i === screen.phase ? "step" : undefined}><span>{text}</span></li>)}
      </ol>
      <div style={shape}>
        <div ref={holdPhoto} className="large">
          <PhotoBox src={photo.src} size={photo.size} alt={photoAlt(map)} parts={parts} lines={lines} isShown={screen.isPhotoShown} hold={screen.holdPhoto} className="absolute inset-0">
            {(on) => (
              <>
                {photoAt && doorAt && isReading && <Lines on={on} photoAt={photoAt} doorAt={doorAt} began={began} isOn={isThinking} />}
                <Found parts={on.parts} />
              </>
            )}
          </PhotoBox>
        </div>
        <div className="news">
          <h1>{found ? `${found}${isReading && reading.step !== "done" ? " so far" : ""}` : doingWords({ by, ...reading })}</h1>
          {isReading && by === "live" && <p className="time">{clock(now)}</p>}
          {isSlow && <p className="slow">{NOTICES.slow}</p>}
        </div>
      </div>
      <Bottom sample={sample} />
    </>
  );
}

export const photoAlt = ({ sample }: Pick<OpenMap, "sample">) => (sample ? `The evacuation map: ${sample.name}` : "Your photo of the evacuation map");

/** In a component of its own, because it changes with every picture and the page around it doesn't. */
function Lines({ on, photoAt, doorAt, began, isOn }: { on: OnPhoto; photoAt: Rect; doorAt: Rect; began: number; isOn: boolean }) {
  const strip = stripAt(photoAt, doorAt, useSweep(began, isOn));
  return <Traced lines={on.lines} strip={{ ...strip, post: { x: strip.post.x - photoAt.x, y: strip.post.y - photoAt.y } }} isGone={!isOn} />;
}

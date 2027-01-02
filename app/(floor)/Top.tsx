import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useAloud } from "@/components/Aloud";
import { Arrow, Lead, pointsRight, Tag } from "@/components/daylight/parts";
import { useBoxes, usePixel } from "@/components/daylight/useBoxes";
import { type ExitName, exitLamps, useExitLight, useOrder } from "@/components/daylight/useExitLight";
import { Spill, Wall } from "@/components/daylight/Wall";
import { Floor } from "@/components/Floor";
import { useIsFlat } from "@/components/FloorTheater";
import { Samples } from "@/components/Samples";
import { ChoosePhoto, TakePhoto } from "@/components/TakePhoto";
import { useFirstFlip } from "@/components/useFirstFlip";
import type { SampleFloor } from "@/components/useSampleFloor";
import { directionsAloud } from "@/lib/aloud";
import { grow } from "@/lib/daylight/beam";
import { lightFrom } from "@/lib/floor/light";
import type { Rect } from "@/lib/floor/types";
import { findSample } from "@/lib/samples";
import type { Answers } from "@/lib/samples.server";
import { DAYLIGHT } from "@/lib/scene/look";
import { NOTICES } from "@/lib/words";

export const VIEW = { tilt: 0.58 };
const HANGS_MS = 900; // So long the photo just hangs there. Then the map comes off it.
const CLEAR = 680; // Pixels of the drawing. The light is this wide at the top, so its edge runs between the headline and the photo, and through neither.
const LINES = ["Snap the", "evacuation map", "on the wall and", "see the way out."];

type Props = {
  hotel: SampleFloor | null;
  answers: Answers;
  isOn: boolean;
  isCovered: boolean;
  /** The exit has opened for the first time. */
  isLit: boolean;
  onLit(): void;
};

/** What Exit B does, and next to it the real thing. A photo of a map hangs on the wall, the map comes off it, and there stands the building. Its exit opens, and light falls on the words. */
export function Top({ hotel, answers, isOn, isCovered, isLit, onLit }: Props) {
  const page = useRef<HTMLElement>(null);
  const p = usePixel() ?? 1;
  const isPlan = useIsFlat();
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [show, setShow] = useState<"photo" | "build" | "floor">("photo");
  const [isReady, setIsReady] = useState(false);
  const [pitch, holdPitch] = useBoxes();
  const [samples, holdSamples] = useBoxes();
  const [answer, holdAnswer] = useBoxes();
  const { says, isBlocked, isBuilt, isTheirs, button, floor: { onBuilt, ...flip } } = useFirstFlip(false, !isCovered);

  useEffect(() => {
    if (!isReady || show !== "photo") return;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => {
      setShow("build");
      onLit();
    }, isStill ? 0 : HANGS_MS);
    return () => clearTimeout(timer);
  }, [isReady, show, onLit]);

  const exit: ExitName = isBlocked ? "b" : "a";
  const places = useMemo((): Record<ExitName, Rect[]> => {
    const words = [...pitch, ...samples].map((place) => grow(place, 14 * p));
    if (words.length === 0) return { a: [], b: [] };
    const top = { x: 0, y: 0, width: CLEAR * p, height: 0 };
    return { a: [...words, top], b: [...words, ...answer.map((place) => grow(place, 6 * p)), top] };
  }, [p, pitch, samples, answer]);
  const at = (x: number, y: number): Rect => ({ x: x * p, y: y * p, width: 0, height: 0 });
  const { beams, turns, look } = useExitLight({
    page, places, p, now: isLit ? exit : null, mid: at(213, 410), low: at(330, 750), high: at(1134, 219), isStill: true,
    flow: hotel ? lightFrom(hotel.plan.floor, hotel.plan.ways[exit]?.destination.id ?? null) : 0, tilt: isPlan ? 0 : VIEW.tilt,
  });
  const order = useOrder(isLit ? exit : "dark");
  const lamps = exitLamps(beams, isLit ? exit : null);

  const { photo, cut } = findSample("hotel")!;
  const directions = (says.isBlocked ? answers.blocked : answers.normal)!;
  const { turn, big } = directions.steps[0];
  const arrow = <Arrow turn={turn} />;
  useAloud(isTheirs ? directionsAloud(isBlocked ? answers.blocked : answers.normal, { isBlocked, noStairs: false }) : "");
  /** It stays behind the next section while that slides over it. So the Tab key could go to buttons nobody sees. */
  const comeBack = ({ target }: React.FocusEvent) => {
    if (scrollY > 0 && target.matches(":focus-visible")) scrollTo({ top: 0 });
  };
  return (
    <section ref={page} className="page top" data-way={order.now} data-before={order.before} data-dark={!isLit || undefined} data-plan={isPlan || undefined} style={turns} onFocus={comeBack}>
      <div className="room" hidden={!isOn}>
        <div className="wall" />
        <Wall lamps={lamps} order={order} />
        <div className="hangs" data-lifted={isLit || undefined} style={{ "--ratio": photo.width / photo.height, "--cut": cut } as CSSProperties}>
          <div className="print">
            {/* eslint-disable-next-line @next/next/no-img-element -- The 3D floor needs exactly this file. */}
            <img ref={holdPhoto} fetchPriority="high" src={photo.src} width={photo.width} height={photo.height} alt="A photo of an evacuation map on a wall" />
          </div>
        </div>
      </div>
      {isOn && <Spill lamps={lamps} order={order} isGone={false} />}
      <div className="frame">
        <div ref={holdPitch} className="pitch">
          <h1>{LINES.map((line) => <span key={line} data-box>{line} </span>)}</h1>
          <p><span data-box>And if it’s blocked, another way out.</span></p>
          <div data-box className="help">
            <TakePhoto className="slab">Take a photo</TakePhoto>
            <ChoosePhoto className="plate">Choose a photo</ChoosePhoto>
          </div>
          <p className="not-pointer-coarse:hidden">{NOTICES.photo}</p>
          <p data-box className="practice">{NOTICES.practice}</p>
        </div>
        {isOn && hotel && photoAt && (
          <div className="front">
            <Floor
              plan={hotel.plan} photo={hotel.photo} light={hotel.light} look={DAYLIGHT} view={VIEW} show={show} photoAt={photoAt} isCovered={isCovered} hasBlockedSign hasDoorways className="floor"
              onReady={() => setIsReady(true)} onBuilt={() => { setShow("floor"); onBuilt(); }} onCamera={look} {...flip}
            >
              {(sign) => (sign.letter || sign.kind === "you" || sign.kind === "blocked" ? <Tag {...sign} /> : null)}
            </Floor>
          </div>
        )}
        <div ref={holdAnswer} className="answer" data-on={isBuilt || undefined}>
          <p data-box className="lead"><Lead words={directions.lead!} letter={directions.letter} /></p>
          <p data-box className="go" data-stale={isBlocked !== says.isBlocked || undefined}>{!pointsRight(turn) && arrow}<span>{big}</span>{pointsRight(turn) && arrow}</p>
          <button type="button" data-box className="plate" {...button} />
        </div>
        <div ref={holdSamples} className="samples">
          <h2>No map nearby? Open one of these.</h2>
          <Samples />
        </div>
      </div>
    </section>
  );
}

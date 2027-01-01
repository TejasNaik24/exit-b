import { type Ref, useState } from "react";
import { Floor } from "@/components/Floor";
import { PhotoBox } from "@/components/PhotoBox";
import { type SampleFloor, useSampleFloor } from "@/components/useSampleFloor";
import { useStory } from "@/components/useStory";
import type { Says } from "@/lib/motion/ways";
import { partsOf } from "@/lib/reading/found";
import { findSample, type SampleId } from "@/lib/samples";
import { GREY } from "@/lib/scene/look";
import { bigWords, moreWords, noWayOut } from "@/lib/words";

// One floor stays in view, and the texts scroll by next to it. The first four tell how it works. Then people try it out themselves.

const button = "min-h-11 border px-4 py-2 text-left";
const block = "grid min-h-screen content-center gap-3 p-6";
const BLOCKED = 4;
const NO_STAIRS = 5;

/** `isOn`: nothing else needs the 3D picture now. */
export function HowItWorks({ hotel, isOn, ref }: { hotel: SampleFloor | null; isOn: boolean; ref: Ref<HTMLElement> }) {
  const { beat, found, text, follow } = useStory();
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isPhoto, setIsPhoto] = useState(true);
  const [isBlocked, setIsBlocked] = useState(false);
  const [noStairs, setNoStairs] = useState(false);
  const [chosen, setChosen] = useState<SampleId>("hotel");
  const [says, setSays] = useState<Says>({ isBlocked: false, noStairs: false, isClosed: false });
  const other = useSampleFloor("office");

  const { photo } = findSample("hotel")!;
  const parts = hotel ? partsOf(hotel.plan.sign) : [];
  const isHotel = beat < NO_STAIRS || chosen === "hotel";
  const shown = isHotel ? hotel : other;
  const ways = shown && (says.noStairs ? shown.plan.stepFree : shown.plan.ways);
  const route = (says.isBlocked ? ways?.b : ways?.a) ?? null;
  const directions = route ? route.steps.map(({ text }, i) => <p key={i}><b className="text-xl">{bigWords(text)}</b> {moreWords(text)}</p>) : <p className="text-xl">{noWayOut(says).title} {noWayOut(says).text}</p>;
  return (
    <section ref={ref} className="relative grid grid-cols-[360px_1fr]">
      <div>
        <div ref={text(0)} className={block}>
          <h3 className="text-3xl">Take a photo of it</h3>
          <p>Straight on works best. A bit of an angle is fine.</p>
        </div>
        <div ref={text(1)} className={block}>
          <h3 className="text-3xl">Gemini reads it</h3>
          <p>It finds where you are, then every hallway, door and exit. Each one is drawn where Gemini saw it.</p>
        </div>
        <div ref={text(2)} className={block}>
          <h3 className="text-3xl">The map becomes a floor</h3>
          <p>It comes off the photo and lies down. The walls rise where they&apos;re printed.</p>
        </div>
        <div ref={text(3)} className={block}>
          <h3 className="text-3xl">You see the way out</h3>
          {hotel?.plan.ways.a?.steps.map(({ text }, i) => <p key={i}>{text}</p>)}
        </div>
        <div ref={text(BLOCKED)} className={block}>
          <h2 className="text-3xl">Know two ways out</h2>
          <p>Smoke, a locked door, a crowd. Press the button, and Exit B takes you the other way.</p>
          <button className={button} onClick={() => setIsBlocked(!isBlocked)}>{isBlocked ? "Back to Exit A" : "What if it's blocked?"}</button>
          {directions}
        </div>
        <div ref={text(NO_STAIRS)} className={block}>
          <h2 className="text-3xl">Can&apos;t take the stairs?</h2>
          <p>Switch on “No stairs.” The hotel has no way out like that, and Exit B says so. The office has one.</p>
          <label><input type="checkbox" checked={noStairs} onChange={({ target }) => setNoStairs(target.checked)} /> No stairs</label>
          {(["hotel", "office"] as const).map((id) => <button key={id} aria-pressed={chosen === id} className={`${button} aria-pressed:font-semibold`} onClick={() => setChosen(id)}>{findSample(id)!.name}</button>)}
          {directions}
        </div>
        <div className="h-screen" />
      </div>
      <div className="sticky top-0 h-screen">
        {isHotel && (
          <PhotoBox src={photo.src} size={photo} alt="The evacuation map of a hotel in Japan" parts={parts.slice(0, Math.round(found * parts.length))} lines={[]} isShown={isOn && isReady ? isPhoto : beat < 2} hold={holdPhoto} className="absolute inset-10 top-20">
            {({ parts }) => parts.map(({ key, kind, points: [p, q] }) =>
              kind === "hallway" ? <line key={key} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={GREY.found} strokeWidth={3} />
              : kind === "map" || kind === "point" ? null
              : <circle key={key} cx={p.x} cy={p.y} r={kind === "you" ? 8 : kind === "exit" ? 7 : 3.5} fill={kind === "you" ? GREY.you : kind === "exit" ? GREY.wayOut : GREY.found} stroke="#fff" strokeWidth={2} />)}
          </PhotoBox>
        )}
        {isOn && shown && (
          <Floor
            key={shown.id} plan={shown.plan} photo={shown.photo} light={shown.light} look={GREY} className="absolute inset-4 top-16 p-8 pt-12"
            {...(isHotel && { show: "photo", follow, photoAt })}
            isBlocked={beat === BLOCKED && isBlocked} noStairs={beat === NO_STAIRS && noStairs}
            onReady={() => setIsReady(true)} onPhoto={setIsPhoto} onSays={setSays}
          >
            {({ text, kind, isClosed, letter }) => (
              <span className="block rounded-sm px-1.5 py-0.5 text-xs" style={{ background: kind === "you" ? GREY.you : isClosed ? GREY.blocked : letter ? GREY.wayOut : "#ffffffd0", color: kind === "you" || letter ? "#fff" : "#333" }}>{text}</span>
            )}
          </Floor>
        )}
      </div>
    </section>
  );
}

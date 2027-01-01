import { type Ref, useEffect, useState } from "react";
import { useAloud } from "@/components/Aloud";
import { Floor } from "@/components/Floor";
import { Mark } from "@/components/Mark";
import { PhotoBox } from "@/components/PhotoBox";
import { type SampleFloor, useSampleFloor } from "@/components/useSampleFloor";
import { useStory } from "@/components/useStory";
import { directionsAloud } from "@/lib/aloud";
import type { Directions } from "@/lib/directions";
import type { Says } from "@/lib/motion/ways";
import { partsOf } from "@/lib/reading/found";
import { findSample } from "@/lib/samples";
import type { Answers } from "@/lib/samples.server";
import { GREY } from "@/lib/scene/look";
import { blockWords, CANT_USE_STAIRS, noWayOut } from "@/lib/words";

// One floor stays in view, and the texts scroll by next to it. The first four tell how it works. Then people try it out themselves.

const button = "min-h-11 border px-4 py-2 text-left";
const block = "grid min-h-screen content-center gap-3 p-6";
const BLOCKED = 4;
const NO_STAIRS = 5;

const NO_STEP_FREE = noWayOut({ isBlocked: false, noStairs: true });

type Props = {
  hotel: SampleFloor | null;
  answers: Record<"hotel" | "office", Answers>;
  /** Nothing else needs the 3D picture now. */
  isOn: boolean;
  isCovered: boolean;
  ref: Ref<HTMLElement>;
};

export function HowItWorks({ hotel, answers, isOn, isCovered, ref }: Props) {
  const parts = hotel ? partsOf(hotel.plan.sign) : [];
  const { beat, found, text, follow } = useStory(parts.length);
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isPhoto, setIsPhoto] = useState(true);
  const [isBlocked, setIsBlocked] = useState(false);
  const [noStairs, setNoStairs] = useState(false);
  const [chosen, setChosen] = useState<"hotel" | "office">("hotel");
  /** The part someone has tried out last. Before that, a screen reader says nothing by itself. */
  const [tried, setTried] = useState<number | null>(null);
  const [says, setSays] = useState<Says>({ isBlocked: false, noStairs: false, isClosed: false });
  const other = useSampleFloor("office");

  const { photo } = findSample("hotel")!;
  const isHotel = beat < NO_STAIRS || chosen === "hotel";
  const shown = isHotel ? hotel : other;
  // The words wait for the floor, so you first see why they change. Without a floor there's nothing to wait for.
  const follows = (place: number) => beat === place && isReady && shown !== null;
  const otherWay = answers.hotel[(follows(BLOCKED) ? says.isBlocked : isBlocked) ? "blocked" : "normal"];
  const stepFree = answers[chosen][(follows(NO_STAIRS) ? says.noStairs : noStairs) ? "noStairs" : "normal"];
  // What's said comes from the buttons alone. The floor plays everything again when someone scrolls back to it, and that's no news.
  useAloud(
    tried === BLOCKED ? directionsAloud(answers.hotel[isBlocked ? "blocked" : "normal"], { isBlocked, noStairs: false })
    : tried === NO_STAIRS ? directionsAloud(answers[chosen][noStairs ? "noStairs" : "normal"], { isBlocked: false, noStairs })
    : "",
  );
  useEffect(() => () => setTried(null), []); // Someone who leaves the page and comes back hasn't pressed anything yet.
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
          <p>It comes off the photo and lies down. The walls rise where they’re printed.</p>
        </div>
        <div ref={text(3)} className={block}>
          <h3 className="text-3xl">You see the way out</h3>
          <Way directions={answers.hotel.normal} />
        </div>
        <div ref={text(BLOCKED)} className={block}>
          <h2 className="text-3xl">Know two ways out</h2>
          <p>Smoke, a locked door, a crowd. Press the button, and Exit B takes you the other way.</p>
          <button className={button} onClick={() => { setIsBlocked(!isBlocked); setTried(BLOCKED); }}>{blockWords(isBlocked)}</button>
          <Way directions={otherWay} />
        </div>
        <div ref={text(NO_STAIRS)} className={block}>
          <h2 className="text-3xl">Need a way without stairs?</h2>
          <p>Turn on “{CANT_USE_STAIRS}.” The hotel has no way out like that, and Exit B says so. The office has one.</p>
          <label><input type="checkbox" role="switch" checked={noStairs} onChange={({ target }) => { setNoStairs(target.checked); setTried(NO_STAIRS); }} /> {CANT_USE_STAIRS}</label>
          {(["hotel", "office"] as const).map((id) => <button key={id} aria-pressed={chosen === id} className={`${button} aria-pressed:font-semibold`} onClick={() => { setChosen(id); setTried(NO_STAIRS); }}>{findSample(id)!.name}</button>)}
          <Way directions={stepFree} />
        </div>
        <div className="h-screen" />
      </div>
      <div className="sticky top-0 h-screen">
        {isHotel && (
          <PhotoBox src={photo.src} size={photo} alt="The evacuation map of a hotel in Japan" parts={parts.slice(0, found)} lines={[]} isShown={isOn && isReady ? isPhoto : beat < 2} hold={holdPhoto} className="absolute inset-10 top-20">
            {({ parts }) => parts.map(({ key, kind, points: [p, q] }) =>
              kind === "hallway" ? <line key={key} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={GREY.found} strokeWidth={3} />
              : kind === "map" || kind === "point" ? null
              : <Mark key={key} kind={kind} at={p} look={GREY} />)}
          </PhotoBox>
        )}
        {isOn && shown && (
          <Floor
            key={shown.id} plan={shown.plan} photo={shown.photo} light={shown.light} look={GREY} isCovered={isCovered} className="absolute inset-4 top-16 p-8 pt-12"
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

/** The directions, or that there are none. Only the switch for stairs can lead to that. */
function Way({ directions }: { directions: Directions | null }) {
  if (!directions) return <p className="text-xl">{NO_STEP_FREE.title} {NO_STEP_FREE.text}</p>;
  return (
    <>
      <p>{directions.lead}</p>
      <ol>{directions.steps.map(({ big, after, more }, i) => <li key={i}><b className="text-xl">{big}</b> {after} {more}</li>)}</ol>
    </>
  );
}

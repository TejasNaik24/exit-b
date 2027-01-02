import { type CSSProperties, type RefCallback, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAloud } from "@/components/Aloud";
import { Found } from "@/components/daylight/Drawn";
import { Hallway } from "@/components/daylight/Hallway";
import { Arrow, Lead, pointsRight, shutName, Switch, Tag } from "@/components/daylight/parts";
import { besideDoor, onPhoto as placeOn, photoLight } from "@/components/daylight/photoLight";
import { useBoxes, usePixel } from "@/components/daylight/useBoxes";
import { type ExitName, exitLamps, useExitLight, useOrder } from "@/components/daylight/useExitLight";
import { type Lamp, Spill, Wall } from "@/components/daylight/Wall";
import { Floor } from "@/components/Floor";
import { useIsFlat } from "@/components/FloorTheater";
import { PhotoBox } from "@/components/PhotoBox";
import { type SampleFloor, useSampleFloor } from "@/components/useSampleFloor";
import { useStory } from "@/components/useStory";
import { directionsAloud } from "@/lib/aloud";
import { angleTo, degrees, stripAt } from "@/lib/daylight/beam";
import type { Directions } from "@/lib/directions";
import { aheadOf } from "@/lib/floor/ahead";
import { photoBox } from "@/lib/floor/camera";
import { boxOf, lightFrom } from "@/lib/floor/light";
import { toPixels } from "@/lib/floor/straighten";
import type { Rect } from "@/lib/floor/types";
import type { Plan, Says } from "@/lib/motion/ways";
import { partsOf } from "@/lib/reading/found";
import { findSample } from "@/lib/samples";
import type { Answers } from "@/lib/samples.server";
import { DAYLIGHT } from "@/lib/scene/look";
import { blockWords, CANT_USE_STAIRS, noWayOut } from "@/lib/words";
import { VIEW } from "./Top";

// One floor stays in view, and the texts scroll by next to it. The first four tell how it works. Then people try it out themselves.

const READING = 1;
const WAY_OUT = 3;
const BLOCKED = 4;
const NO_STAIRS = 5;

const STRIP_MS = 19_000; // Where the strip of light rests on the photo, before Gemini reads it.
const LONG = 2; // A building that is more than twice as long as it's deep has smaller doorways.
const NO_STEP_FREE = noWayOut({ isBlocked: false, noStairs: true });

type Props = {
  hotel: SampleFloor | null;
  answers: Record<"hotel" | "office", Answers>;
  /** Nothing else needs the 3D picture now. */
  isOn: boolean;
  isCovered: boolean;
  /** The map still lies flat in its photo. */
  isPhoto: boolean;
  onPhoto(isPhoto: boolean): void;
  hold: RefCallback<HTMLElement>;
};

export function HowItWorks({ hotel, answers, isOn, isCovered, isPhoto, onPhoto, hold }: Props) {
  const parts = useMemo(() => (hotel ? partsOf(hotel.plan.sign) : []), [hotel]);
  const { beat, found, text, follow } = useStory(parts.length);
  const p = usePixel() ?? 1;
  const isPlan = useIsFlat();
  const page = useRef<HTMLElement>(null);
  const holdPage = useCallback((element: HTMLElement | null) => {
    page.current = element;
    hold(element);
  }, [hold]);
  const [[slot], holdSlot] = useBoxes();
  const [[ajar], holdAjar] = useBoxes();
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [ready, setReady] = useState<"hotel" | "apartments" | "office" | null>(null);
  const [isBlocked, setIsBlocked] = useState(false);
  const [noStairs, setNoStairs] = useState(false);
  const [chosen, setChosen] = useState<"hotel" | "office">("hotel");
  /** The part someone has tried out last. Before that, a screen reader says nothing by itself. */
  const [tried, setTried] = useState<number | null>(null);
  const [says, setSays] = useState<Says>({ isBlocked: false, noStairs: false, isClosed: false });
  const other = useSampleFloor("office");

  const { photo, cut } = findSample("hotel")!;
  const isHotel = beat < NO_STAIRS || chosen === "hotel";
  const shown = isHotel ? hotel : other;
  const isReady = ready !== null;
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

  // While Gemini reads, a door beside the photo is ajar, like in the app. Once it has found the map, the door opens.
  const isPhotoShown = isHotel && (isOn && isReady ? isPhoto : beat < 2);
  const pictureAt = slot ? photoBox(photo, slot) : null;
  const map = pictureAt && found > 0 ? parts.find(({ kind }) => kind === "map") : undefined;
  const strip = pictureAt && ajar ? stripAt(pictureAt, ajar, STRIP_MS) : null;
  const light = pictureAt && ajar && strip ? photoLight({
    photoAt: pictureAt, ajar, strip, p, isReading: isPhotoShown,
    map: map ? map.where.map((point) => placeOn(pictureAt, toPixels(point, photo), photo.width)) : null,
    isWhole: isPhotoShown && (beat > READING || (found > 0 && found === parts.length)),
  }) : null;

  // After that, light comes out of the exit that is open. It falls on the text in the middle of the window.
  const ways = shown && (beat === NO_STAIRS && noStairs ? shown.plan.stepFree : shown.plan.ways);
  const exit: ExitName = beat === BLOCKED && isBlocked ? "b" : "a";
  const way = ways?.[exit] ?? null;
  const isLit = isOn && !isPhotoShown && beat >= WAY_OUT && way !== null && ready === shown?.id;
  const places = useMemo((): Record<ExitName, Rect[]> => {
    const words = [{ x: 40, y: 330, width: 450, height: 250 }, { x: 40, y: 150, width: 450, height: 640 }].map(({ x, y, width, height }) => ({ x: x * p, y: y * p, width: width * p, height: height * p }));
    return { a: words, b: words };
  }, [p]);
  const middle: Rect = { x: 260 * p, y: 450 * p, width: 0, height: 0 };
  const { beams, turns, look } = useExitLight({
    page, places, p, now: isLit ? exit : null, mid: middle, low: middle, isStill: true,
    flow: shown ? lightFrom(shown.plan.floor, (way ?? shown.plan.ways.a)?.destination.id ?? null) : 0, tilt: isPlan ? 0 : VIEW.tilt,
  });
  const order = useOrder(isLit ? exit : "shade");
  const lamps = exitLamps(beams, isLit ? exit : null);
  const more: Lamp[] = light && strip && pictureAt && ajar ? [light.wide, { name: "strip", beam: strip.beam, isOpen: isPhotoShown && !map && beat <= READING, within: besideDoor(ajar, pictureAt) }] : [];
  const style = isPhotoShown && ajar && pictureAt ? { "--turn": degrees(angleTo({ x: ajar.x, y: ajar.y + ajar.height / 2 }, { x: pictureAt.x + pictureAt.width / 2, y: pictureAt.y + pictureAt.height / 2 })), "--flow": "0deg" } as CSSProperties : turns;
  const hidden = cut * (pictureAt?.height ?? 0);

  return (
    <section ref={holdPage} className="page story" data-way={order.now} data-before={order.before} data-dark={!isLit || undefined} style={style}>
      <div className="room" hidden={!isOn}>
        <div className="wall" />
        <Wall lamps={[...lamps, ...more]} order={order} spot={light?.spot} photo={pictureAt && { ...pictureAt, y: pictureAt.y + hidden, height: pictureAt.height - hidden }} isDim={isPhotoShown} />
        <span ref={holdAjar} className="doorway ajar" data-open={map ? "wide" : undefined} data-gone={!isPhotoShown || undefined} aria-hidden><i /></span>
        <div ref={holdSlot} className="slot" style={{ "--cut": cut } as CSSProperties}>
          <PhotoBox src={photo.src} size={photo} alt="The evacuation map of a hotel in Japan" parts={parts.slice(0, found)} lines={[]} isShown={isPhotoShown} hold={holdPhoto} className="absolute inset-0">
            {(on) => <Found parts={on.parts} />}
          </PhotoBox>
        </div>
      </div>
      {isOn && <Spill lamps={lamps} order={order} isGone={isPhotoShown} />}
      {isOn && shown && (
        <div className="stand" data-shape={isLong(shown) ? "long" : undefined}>
          <Floor
            key={shown.id} plan={shown.plan} photo={shown.photo} light={shown.light} look={DAYLIGHT} view={VIEW} isCovered={isCovered} hasBlockedSign hasDoorways className="floor"
            {...(isHotel && { show: "photo", follow, photoAt })}
            isBlocked={beat === BLOCKED && isBlocked} noStairs={beat === NO_STAIRS && noStairs}
            onReady={() => setReady(shown.id)} onPhoto={onPhoto} onSays={setSays} onCamera={look}
          >
            {(sign) => {
              const name = way ? null : shutName(sign, shown.plan.ways);
              return <Tag {...sign} text={name ?? sign.text} isShut={name !== null} />;
            }}
          </Floor>
        </div>
      )}
      <div className="texts">
        <div ref={text(0)} className="text">
          <h2>Take a photo of it</h2>
          <p>Straight on works best. A bit of an angle is fine.</p>
        </div>
        <div ref={text(1)} className="text">
          <h2>Gemini reads it</h2>
          <p>It finds where you are, then every hallway, door and exit. Each one is drawn where Gemini saw it.</p>
        </div>
        <div ref={text(2)} className="text">
          <h2>The map becomes a floor</h2>
          <p>It comes off the photo and lies down. The walls rise where they’re printed.</p>
        </div>
        <div ref={text(WAY_OUT)} className="text">
          <h2>You see the way out</h2>
          <Way directions={answers.hotel.normal} plan={hotel?.plan} hasDoors />
        </div>
        <div ref={text(BLOCKED)} className="text">
          <h2>Know two ways out</h2>
          <p>Smoke, a locked door, a crowd. Press the button, and Exit B takes you the other way.</p>
          <button type="button" className="slab" onClick={() => { setIsBlocked(!isBlocked); setTried(BLOCKED); }}>{blockWords(isBlocked)}</button>
          <Way directions={otherWay} plan={hotel?.plan} isBlocked={isBlocked} isStale={follows(BLOCKED) && isBlocked !== says.isBlocked} />
        </div>
        <div ref={text(NO_STAIRS)} className="text">
          <h2>Need a way without stairs?</h2>
          <p>Turn on “{CANT_USE_STAIRS}.” The hotel has no way out like that, and Exit B says so. The office has one.</p>
          <div role="group" aria-label="Map" className="ways">
            {(["hotel", "office"] as const).map((id) => <button key={id} type="button" aria-pressed={chosen === id} onClick={() => { setChosen(id); setTried(NO_STAIRS); }}><b>{findSample(id)!.name}</b></button>)}
          </div>
          <Switch isOn={noStairs} set={(isOn) => { setNoStairs(isOn); setTried(NO_STAIRS); }}>{CANT_USE_STAIRS}</Switch>
          {/* The old way is still there for a moment. Then nothing may say "Take the stairs". */}
          <Way directions={stepFree} isQuiet={noStairs && follows(NO_STAIRS) && !says.noStairs} isStale={follows(NO_STAIRS) && noStairs !== says.noStairs} />
        </div>
      </div>
    </section>
  );
}

const isLong = ({ plan }: SampleFloor) => {
  const { width, height } = boxOf(plan.floor.outline);
  return width > LONG * height;
};

type WayProps = {
  directions: Directions | null;
  /** With it, there's the view down the hallway too. */
  plan?: Plan;
  isBlocked?: boolean;
  hasDoors?: boolean;
  /** The way has changed already, and the words are about to. */
  isStale?: boolean;
  isQuiet?: boolean;
};

/** The directions, or that there are none. Only the switch for stairs can lead to that. */
function Way({ directions, plan, isBlocked = false, hasDoors = false, isStale = false, isQuiet = false }: WayProps) {
  if (!directions) return <div className="nothing"><p>{NO_STEP_FREE.title}</p> <p>{NO_STEP_FREE.text}</p></div>;
  const { letter, lead, steps: [first, ...rest] } = directions;
  const view = plan && aheadOf(plan, { isBlocked: letter === "B", noStairs: false }, 0, isBlocked);
  const arrow = <Arrow turn={first.turn} />;
  return (
    <div className="answer">
      <p className="lead">{lead && <Lead words={lead} letter={letter} />}</p>
      <ol>
        <li>
          <p className="go" data-stale={isStale || undefined}>{!pointsRight(first.turn) && arrow}<b>{first.big}</b>{pointsRight(first.turn) && arrow}</p>
          {plan !== undefined && <div className="view" aria-hidden>{view && <Hallway key={letter} {...view} isLeft={isStale} />}</div>}
          {first.more && <p className={hasDoors ? undefined : "sr-only"}>{first.more}</p>}
        </li>
        {rest.map(({ big, after, more }, i) => <li key={i} className="then"><b>{big}</b> {[after, isQuiet ? "" : more].filter(Boolean).join(". ")}</li>)}
      </ol>
    </div>
  );
}

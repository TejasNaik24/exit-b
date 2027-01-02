"use client";

import { type CSSProperties, useMemo, useRef, useState } from "react";
import { useAloud } from "@/components/Aloud";
import { Logo, shutName, Tag } from "@/components/daylight/parts";
import { besideDoor, onPhoto, photoLight } from "@/components/daylight/photoLight";
import { useBoxes, usePixel } from "@/components/daylight/useBoxes";
import { useCut } from "@/components/daylight/useCut";
import { type ExitName, exitLamps, useExitLight, useOrder } from "@/components/daylight/useExitLight";
import { GATE_ORDER, useGate } from "@/components/daylight/useGate";
import { useSweep } from "@/components/daylight/useSweep";
import { Beams, type Lamp, type Order, Spill, Wall } from "@/components/daylight/Wall";
import { Floor, type FloorHandle } from "@/components/Floor";
import { useIsFlat } from "@/components/FloorTheater";
import { useAddress, useOpenMap, useSession } from "@/components/MapSession";
import { ProblemNote } from "@/components/ProblemNote";
import { useArrived } from "@/components/useArrived";
import { useFloorScreen } from "@/components/useFloorScreen";
import { useSkip } from "@/components/useSkip";
import { WaysIn } from "@/components/WaysIn";
import { aloud, stepAloud } from "@/lib/aloud";
import { angleTo, degrees, grow, stripAt } from "@/lib/daylight/beam";
import { directionsOf } from "@/lib/directions";
import { photoBox } from "@/lib/floor/camera";
import { boxOf, lightFrom } from "@/lib/floor/light";
import { toPixels } from "@/lib/floor/straighten";
import type { Rect, XY } from "@/lib/floor/types";
import type { OpenMap } from "@/lib/reading/session";
import { DAYLIGHT, NIGHT } from "@/lib/scene/look";
import { NOTICES, WALK } from "@/lib/words";
import { litBy } from "./FloorScreen";
import { NightScreen, NightTag } from "./NightScreen";
import { Reading } from "./Reading";
import { Trouble } from "./Trouble";

const SLOW_MS = 60_000;
const TILT = 0.58;
const VIEW = { tilt: TILT };
const LONG = 2; // A building that is more than twice as long as it's deep has smaller doorways. In a big one they'd cover its rooms.

export function App() {
  const { map, isTaking } = useOpenMap();
  const { asked, newMap } = useAddress();
  if (!map) return asked ? null : <Start isTaking={isTaking} />;
  return (
    <>
      <Opened key={map.id} map={map} newMap={newMap} />
      {isTaking && <div className="notice"><Taking /></div>}
      <ProblemNote />
    </>
  );
}

/** An open door, and everything that gets a map in stands in its light. While a photo is being opened, it's only ajar. */
function Start({ isTaking }: { isTaking: boolean }) {
  const { holdGate, holdWords, lamps } = useGate(!isTaking);
  return (
    <main className="page app" data-stage="start" style={{ "--turn": "20deg", "--turn-low": "40deg", "--flow": "0deg" } as CSSProperties}>
      <div className="wall" />
      <Wall lamps={lamps} order={GATE_ORDER} />
      <header className="header"><Logo /></header>
      <span ref={holdGate} className="doorway ajar" data-open={isTaking ? undefined : "wide"} aria-hidden><i /></span>
      <div ref={holdWords} className="ways-in">
        {isTaking ? <Taking /> : <><h1 data-box>Open a map</h1><WaysIn /></>}
      </div>
      <div className="bottom"><p className="practice">{NOTICES.practice}</p></div>
    </main>
  );
}

/** On a phone, a photo needs a moment before it can be sent. */
function Taking() {
  const session = useSession();
  useAloud("Opening your photo.", "aside");
  return (
    <>
      <p className="taking">Opening your photo</p>
      <button type="button" className="plate" onClick={session.cancelPhoto}>Cancel</button>
    </>
  );
}

function Opened({ map, newMap }: { map: OpenMap; newMap(): void }) {
  const session = useSession();
  const arrived = useArrived(map);
  const screen = useFloorScreen(map, session);
  const hand = useRef<FloorHandle>(null);
  const page = useRef<HTMLElement>(null);
  const isPlan = useIsFlat();
  const p = usePixel() ?? 1;
  const [names] = useBoxes();
  const [[slot], holdSlot] = useBoxes();
  const [[ajar], holdAjar] = useBoxes();

  const { stage, by, photo, reading, floor } = map;
  const isReading = stage === "reading";
  const isSlow = by === "live" && isReading && !reading.error && arrived.now > SLOW_MS;
  const isNight = stage === "floor" && !reading.error;
  const [words, setWords] = useState<HTMLElement | null>(null);
  const heardStep = screen.walkedStep ?? screen.heardStep;
  const heard = heardStep === null ? undefined : screen.directions?.steps[heardStep];
  useSkip(stage !== "floor" && !reading.error, session.skip);
  useAloud(aloud(map, { counts: arrived.counts, plan: floor?.plan ?? null, says: screen.says }));
  useAloud(isSlow ? NOTICES.slow : screen.isBack ? `${WALK.back.big}. ${WALK.back.more}` : heard ? stepAloud(heard) : "", "aside");
  useCut(isNight || reading.error ? null : "photo");

  // The floor: light comes out of the exit that is open.
  const plan = floor?.plan ?? null;
  const { isBlocked, noStairs } = screen;
  const ways = noStairs ? plan?.stepFree : plan?.ways;
  const exit: ExitName = isBlocked && ways?.a ? "b" : "a";
  const isDark = stage === "floor" && (screen.isFlat || !ways?.[exit]); // While the map lies flat as a photo, there are no doors.
  const places = useMemo((): Record<ExitName, Rect[]> => {
    const lit = (isOther: boolean) => {
      // Someone who can't use stairs may have no way at all. Then its light still goes out where it was.
      const directions = plan && (directionsOf(plan, { isBlocked: isOther, noStairs }) ?? directionsOf(plan, { isBlocked: isOther, noStairs: false }));
      return directions ? [...litBy(directions, p), ...names.map((name) => grow(name, 20 * p))] : [];
    };
    return { a: lit(false), b: lit(true) };
  }, [plan, noStairs, names, p]);
  const at = (x: number, y: number): Rect => ({ x: x * p, y: y * p, width: 0, height: 0 });
  const way = plan && (ways?.[exit] ?? plan.ways[exit]);
  const { beams, turns, look } = useExitLight({
    page, places, p, now: stage === "floor" ? exit : null, mid: at(213, 802), low: at(950, 802),
    flow: plan ? lightFrom(plan.floor, way?.destination.id ?? null) : 0, tilt: isPlan ? 0 : TILT, isTurned: stage === "floor" && screen.isTurned,
  });

  // The reading: a door is ajar, and its light goes over the photo. Once the map is found, it opens to exactly that shape.
  const photoAt = slot ? photoBox(photo.size, slot) : null;
  const mapPart = arrived.parts.find(({ kind }) => kind === "map");
  const corners = photoAt && mapPart ? mapPart.where.map((point) => onPhoto(photoAt, toPixels(point, photo.size), photo.size.width)) : null;
  const isWhole = (isReading && reading.step === "done") || (stage === "building" && screen.isPhotoShown); // 3D takes over in full light.
  const light = photoAt && ajar ? photoLight({ photoAt, ajar, map: corners, strip: stripAt(photoAt, ajar, mapPart?.at ?? arrived.now), isWhole, isReading, p }) : null;

  const now = stage === "floor" ? exit : "strip";
  const order = useOrder(now);
  const lamps: Lamp[] = [
    ...exitLamps(beams, stage === "floor" && !isDark ? exit : null),
    ...(light ? [light.wide] : []),
  ];
  const style = photoAt && ajar && stage !== "floor" ? { "--turn": degrees(angleTo(middleOf(ajar), middleOf(photoAt))), "--flow": "0deg" } as CSSProperties : turns;

  if (isNight && screen.floor) {
    return (
      <main ref={page} data-night>
        <div className="n-stand">
          <Floor {...screen.floor} isFlat={false} ref={hand} look={NIGHT} view={VIEW} isNight words={words} hasBlockedSign className="n-floor data-asking:cursor-crosshair">
            {(sign) => <NightTag {...sign} isOn={sign.letter === screen.directions?.letter} />}
          </Floor>
        </div>
        <NightScreen map={map} screen={screen} holdWords={setWords} newMap={newMap} reset={() => hand.current?.move("home")} />
      </main>
    );
  }
  return (
    <main
      ref={page} className="page app" data-stage={reading.error ? "error" : stage} data-way={now} data-before={order.before}
      data-dark={isDark || reading.error !== null || undefined} data-turned={(stage === "floor" && screen.isTurned) || undefined} style={style}
    >
      <div className="wall" />
      {reading.error ? <Wall lamps={[]} order={order} /> : (
        <>
          <Wall lamps={lamps} order={order} spot={stage === "floor" ? null : light?.spot} photo={stage === "floor" ? null : photoAt} isDim={screen.isPhotoShown}>
            {photoAt && ajar && isReading && <Sweep photoAt={photoAt} ajar={ajar} began={map.began} isOpen={!corners && !isWhole} order={order} />}
          </Wall>
          <Spill lamps={lamps.slice(0, 2)} order={order} isGone={screen.isFlat || screen.isTurned} />
        </>
      )}
      {reading.error ? <Trouble map={map} newMap={newMap} />
        : <Reading map={map} arrived={arrived} screen={screen} holdPhoto={holdSlot} holdDoor={holdAjar} photoAt={photoAt} doorAt={ajar ?? null} isSlow={isSlow} cancel={newMap} />}
      {screen.floor && plan && (
        <div className="stand" data-shape={isLong(plan.floor.outline) ? "long" : undefined} data-plan={isPlan || undefined}>
          <Floor {...screen.floor} ref={hand} look={DAYLIGHT} view={VIEW} onCamera={look} hasBlockedSign hasDoorways className="floor data-asking:cursor-crosshair">
            {(sign) => {
              const name = screen.exits.length === 0 ? shutName(sign, plan.ways) : null;
              return <Tag {...sign} text={name ?? sign.text} isShut={name !== null} />;
            }}
          </Floor>
        </div>
      )}
    </main>
  );
}

/** In a component of its own, because it changes with every picture and the page around it doesn't. */
function Sweep({ photoAt, ajar, began, isOpen, order }: { photoAt: Rect; ajar: Rect; began: number; isOpen: boolean; order: Order }) {
  const { beam } = stripAt(photoAt, ajar, useSweep(began, isOpen));
  return <Beams lamps={[{ name: "strip", beam, isOpen, within: besideDoor(ajar, photoAt) }]} order={order} />;
}

const middleOf = ({ x, y, width, height }: Rect): XY => ({ x: x + width / 2, y: y + height / 2 });
const isLong = (outline: XY[]) => boxOf(outline).width > LONG * boxOf(outline).height;

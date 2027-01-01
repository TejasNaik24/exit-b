"use client";

import { type CSSProperties, useMemo, useRef } from "react";
import { useAloud } from "@/components/Aloud";
import { Logo, Tag } from "@/components/daylight/parts";
import { useBoxes, usePixel } from "@/components/daylight/useBoxes";
import { useCut } from "@/components/daylight/useCut";
import { type ExitName, exitLamps, useExitLight, useOrder } from "@/components/daylight/useExitLight";
import { useSweep } from "@/components/daylight/useSweep";
import { Beams, type Lamp, type Order, Spill, type Spot, Wall } from "@/components/daylight/Wall";
import { Floor, type FloorHandle } from "@/components/Floor";
import { useIsFlat } from "@/components/FloorTheater";
import { useAddress, useOpenMap, useSession } from "@/components/MapSession";
import { ProblemNote } from "@/components/ProblemNote";
import { useArrived } from "@/components/useArrived";
import { useFloorScreen } from "@/components/useFloorScreen";
import { useSkip } from "@/components/useSkip";
import { WaysIn } from "@/components/WaysIn";
import { aloud, stepAloud } from "@/lib/aloud";
import { angleTo, beamFrom, cornersOf, degrees, doorOf, grow, type Strip, stripAt } from "@/lib/daylight/beam";
import { directionsOf } from "@/lib/directions";
import { photoBox } from "@/lib/floor/camera";
import { boxOf, lightFrom } from "@/lib/floor/light";
import type { FloorSign } from "@/lib/floor/signs";
import { toPixels } from "@/lib/floor/straighten";
import type { Rect, XY } from "@/lib/floor/types";
import type { OpenMap } from "@/lib/reading/session";
import { DAYLIGHT } from "@/lib/scene/look";
import { NOTICES } from "@/lib/words";
import { FloorScreen, litBy } from "./FloorScreen";
import { Reading } from "./Reading";
import { Trouble } from "./Trouble";

const SLOW_MS = 60_000;
const TILT = 0.58;
const VIEW = { tilt: TILT };
const AROUND = 1.02; // The light on the map is a little bigger than the map.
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
  const p = usePixel() ?? 1;
  const [[gate], holdGate] = useBoxes();
  const [words, holdWords] = useBoxes();
  const lit = words.map((place) => grow(place, 26 * p));
  const beam = gate && lit.length > 0 ? beamFrom(doorOf(gate, lit), lit, p) : null;
  return (
    <main className="page app" data-stage="start" style={{ "--turn": "20deg", "--turn-low": "40deg", "--flow": "0deg" } as CSSProperties}>
      <div className="wall" />
      <Wall lamps={[{ name: "start", beam, isOpen: !isTaking }]} order={START} />
      <header className="header"><Logo /></header>
      <span ref={holdGate} className="doorway ajar" data-open={isTaking ? undefined : "wide"} aria-hidden><i /></span>
      <div ref={holdWords} className="ways-in">
        {isTaking ? <Taking /> : <><h1 data-box>Open a map</h1><WaysIn /></>}
      </div>
      <div className="bottom"><p className="practice">{NOTICES.practice}</p></div>
    </main>
  );
}
const START: Order = { now: "start", before: "nothing" };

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
  const [names, holdName] = useBoxes();
  const [[slot], holdSlot] = useBoxes();
  const [[ajar], holdAjar] = useBoxes();

  const { stage, by, photo, reading, floor } = map;
  const isReading = stage === "reading";
  const isSlow = by === "live" && isReading && !reading.error && arrived.now > SLOW_MS;
  const heard = screen.heardStep === null ? undefined : screen.directions?.steps[screen.heardStep];
  useSkip(stage !== "floor" && !reading.error, session.skip);
  useAloud(aloud(map, { counts: arrived.counts, plan: floor?.plan ?? null, says: screen.says }));
  useAloud(isSlow ? NOTICES.slow : heard ? stepAloud(heard) : "", "aside");
  useCut(stage === "floor" ? "floor" : reading.error ? null : "photo");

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
  const corners = photoAt && mapPart ? around(mapPart.where.map((point) => on(photoAt, toPixels(point, photo.size), photo.size.width))) : null;
  const wedge = ajar && corners ? [{ x: ajar.x + ajar.width, y: ajar.y }, corners[0], corners[3], { x: ajar.x + ajar.width, y: ajar.y + ajar.height }] : undefined;
  const isWhole = (isReading && reading.step === "done") || (stage === "building" && screen.isPhotoShown); // 3D takes over in full light.
  const strip = photoAt && ajar ? stripAt(photoAt, ajar, mapPart?.at ?? arrived.now) : null;
  const spot: Spot | null = photoAt && strip && {
    ...opened(isWhole || !corners ? cornersOf(grow(photoAt, 14 * p)) : corners, strip),
    isOpen: isWhole || (isReading && corners !== null),
  };

  const now = stage === "floor" ? exit : "strip";
  const order = useOrder(now);
  const lamps: Lamp[] = [
    ...exitLamps(beams, stage === "floor" && !isDark ? exit : null),
    { name: "wide", beam: corners && ajar ? beamFrom(doorOf(ajar, [boxOf(corners)]), [boxOf(corners)], p) : null, isOpen: isReading && corners !== null, within: wedge },
  ];
  const cut = (map.sample?.cut ?? 0) * (photoAt?.height ?? 0);
  const style = photoAt && ajar && stage !== "floor" ? { "--turn": degrees(angleTo(middleOf(ajar), middleOf(photoAt))), "--flow": "0deg" } as CSSProperties : turns;

  return (
    <main
      ref={page} className="page app" data-stage={reading.error ? "error" : stage} data-way={now} data-before={order.before}
      data-dark={isDark || reading.error !== null || undefined} data-turned={(stage === "floor" && screen.isTurned) || undefined} style={style}
    >
      <div className="wall" />
      {reading.error ? <Wall lamps={[]} order={order} /> : (
        <>
          <Wall lamps={lamps} order={order} spot={stage === "floor" ? null : spot} photo={photoAt && stage !== "floor" ? { ...photoAt, y: photoAt.y + cut, height: photoAt.height - cut } : null} isDim={screen.isPhotoShown}>
            {photoAt && ajar && isReading && <Sweep photoAt={photoAt} ajar={ajar} began={map.began} isOpen={!corners && !isWhole} order={order} />}
          </Wall>
          <Spill lamps={lamps.slice(0, 2)} order={order} isGone={screen.isFlat || screen.isTurned} />
        </>
      )}
      {reading.error ? <Trouble map={map} newMap={newMap} />
        : stage === "floor" ? <FloorScreen map={map} screen={screen} holdName={holdName} newMap={newMap} reset={() => hand.current?.move("home")} />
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
  const right = ajar.x + ajar.width - 4;
  return <Beams lamps={[{ name: "strip", beam, isOpen, within: cornersOf({ x: right, y: 0, width: 2 * photoAt.width + photoAt.x, height: 3 * photoAt.height + photoAt.y }) }]} order={order} />;
}

/** Without any way out, the signs on the floor have no letters. But the words below still call them Exit A and Exit B, so they do too. */
const shutName = ({ id, letter }: FloorSign, { a, b }: { a: { destination: { id: string } } | null; b: { destination: { id: string } } | null }) =>
  letter ? null : id === a?.destination.id ? "Exit A" : id === b?.destination.id ? "Exit B" : null;

const middleOf = ({ x, y, width, height }: Rect): XY => ({ x: x + width / 2, y: y + height / 2 });
const on = ({ x, y, width }: Rect, point: XY, whole: number): XY => ({ x: x + (point.x * width) / whole, y: y + (point.y * width) / whole });
const isLong = (outline: XY[]) => boxOf(outline).width > LONG * boxOf(outline).height;

function around(corners: XY[]): XY[] {
  const middle = { x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length, y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length };
  return corners.map(({ x, y }) => ({ x: middle.x + (x - middle.x) * AROUND, y: middle.y + (y - middle.y) * AROUND }));
}

/** Any shape with four corners, and the slit it opens from: where the strip of light crosses it. */
function opened(shape: XY[], { angle, post }: Strip): Pick<Spot, "shape" | "slit"> {
  return {
    shape,
    slit: shape.map((corner) => {
      const along = (corner.x - post.x) * Math.cos(angle) + (corner.y - post.y) * Math.sin(angle);
      return { x: post.x + along * Math.cos(angle), y: post.y + along * Math.sin(angle) };
    }),
  };
}

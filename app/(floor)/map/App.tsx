"use client";

import Link from "next/link";
import { useRef } from "react";
import { Floor, type FloorHandle } from "@/components/Floor";
import { useIsFlat } from "@/components/FloorTheater";
import { useAddress, useOpenMap, useOpenPhoto, useSession } from "@/components/MapSession";
import { PhotoBox } from "@/components/PhotoBox";
import { useArrived } from "@/components/useArrived";
import { useCaughtPhotos } from "@/components/useCaughtPhotos";
import { useFloorScreen } from "@/components/useFloorScreen";
import type { OpenMap } from "@/lib/reading/session";
import { SAMPLES } from "@/lib/samples";
import { GREY } from "@/lib/scene/look";
import { bigWords, clock, countWords, type Help, type Message, moreWords, NOTICES, noWayOut, photoProblem, readingProblem, stairsWords, STEPS, whereAreYou } from "@/lib/words";

// Everything works here, and nothing has a look yet. That comes with the direction that gets picked.

const button = "min-h-11 border px-4 py-2 text-left";

export function App() {
  const { map, isTaking, problem } = useOpenMap();
  const { asked, newMap } = useAddress();
  const session = useSession();
  const openPhoto = useOpenPhoto();
  const isOver = useCaughtPhotos(openPhoto);
  return (
    <>
      {map ? <Opened key={map.id} map={map} newMap={newMap} openPhoto={openPhoto} /> : asked ? null : <Start openPhoto={openPhoto} isTaking={isTaking} />}
      {map && isTaking && <p className="fixed left-6 top-2 z-20 bg-white">Opening your photo</p>}
      {problem && (
        <div role="alert" className="fixed inset-x-6 bottom-6 z-20 border bg-white p-4">
          <Says {...photoProblem(problem)} />
          <button className={button} onClick={() => session.setProblem(null)}>Close</button>
        </div>
      )}
      {isOver && <p className="pointer-events-none fixed inset-0 z-30 grid place-items-center bg-white/90 text-4xl">Drop it anywhere</p>}
    </>
  );
}

const Says = ({ title, text }: Message) => (
  <>
    <p className="text-2xl">{title}</p>
    <p>{text}</p>
  </>
);

function TakePhoto({ openPhoto, text = "Take a photo" }: { openPhoto(photo: Blob): void; text?: string }) {
  return (
    <label className={button}>
      {text}
      <input type="file" accept="image/*" className="sr-only" onChange={({ target }) => {
        if (target.files?.[0]) openPhoto(target.files[0]);
        target.value = ""; // So the same file can be picked again.
      }} />
    </label>
  );
}

const Samples = () => SAMPLES.map(({ id, name }) => <Link key={id} href={`/map?sample=${id}`} className={button}>{name}</Link>);

function Start({ openPhoto, isTaking }: { openPhoto(photo: Blob): void; isTaking: boolean }) {
  return (
    <main className="relative grid max-w-96 gap-4 bg-white p-6">
      <h1 className="text-3xl font-semibold"><Link href="/">Exit B</Link></h1>
      {isTaking ? <p>Opening your photo</p> : <TakePhoto openPhoto={openPhoto} />}
      <p>{NOTICES.photo}</p>
      <p>{NOTICES.practice}</p>
      <Samples />
    </main>
  );
}

function Opened({ map, newMap, openPhoto }: { map: OpenMap; newMap(): void; openPhoto(photo: Blob): void }) {
  const session = useSession();
  const { now, parts, counts } = useArrived(map);
  const screen = useFloorScreen(map, session.built);
  const hand = useRef<FloorHandle>(null);
  const { stage, sample, by, photo, reading, lines } = map;
  const isBuilding = stage === "building";
  return (
    <main className="fixed inset-0 grid grid-cols-[360px_1fr]" onClick={({ target }) => stage !== "floor" && !(target as Element).closest("button, a, label") && session.skip()}>
      <aside className="relative z-10 flex flex-col gap-3 overflow-auto bg-white p-6">
        <p><Link href="/">Exit B</Link></p>
        {reading.error ? (
          <>
            <Says {...readingProblem(reading.error)} />
            {readingProblem(reading.error).help.map((help) => <Way key={help} out={help} openPhoto={openPhoto} />)}
            <button className={button} onClick={newMap}>New map</button>
          </>
        ) : stage === "floor" ? (
          <FloorPanel map={map} screen={screen} newMap={newMap} reset={() => hand.current?.move("home")} />
        ) : (
          <>
            <ol>{STEPS.map((step, i) => <li key={step} className={i === (isBuilding ? 1 : 0) ? "font-semibold" : ""}>{step}</li>)}</ol>
            {!isBuilding && <p className="text-2xl">{reading.heading ?? "Gemini is looking at the map"}</p>}
            <p>{countWords(counts).map(([count, thing]) => `${count} ${thing}`).join(", ")}</p>
            {by === "live" && !isBuilding && <p>{clock(now)}</p>}
            {by === "live" && now > 60_000 && !isBuilding && <p>{NOTICES.slow}</p>}
            <button className={button} onClick={newMap}>Cancel</button>
          </>
        )}
      </aside>
      <div className="relative">
        {stage !== "floor" && (
          <PhotoBox src={photo.src} size={photo.size} alt={sample ? `The evacuation map: ${sample.name}` : "Your photo of the evacuation map"} parts={parts} lines={lines} isShown={screen.isPhotoShown} hold={screen.holdPhoto} className="absolute inset-10">
            {({ parts, lines }) => (
              <>
                {reading.step === "thinking" && lines.slice(0, 80).map(({ a, b }, i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#111" strokeWidth={2} />)}
                {parts.map(({ key, kind, points: [p, q] }) =>
                  kind === "hallway" ? <line key={key} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={GREY.found} strokeWidth={3} />
                  : kind === "map" || kind === "point" ? null
                  : <circle key={key} cx={p.x} cy={p.y} r={kind === "you" ? 8 : kind === "exit" ? 7 : 3.5} fill={kind === "you" ? GREY.you : kind === "exit" ? GREY.wayOut : GREY.found} stroke="#fff" strokeWidth={2} />)}
              </>
            )}
          </PhotoBox>
        )}
        {screen.floor && (
          <Floor {...screen.floor} ref={hand} look={GREY} className="absolute inset-4 p-8 pt-12">
            {({ text, kind, isClosed, letter }) => (
              <span className="block rounded-sm px-1.5 py-0.5 text-xs" style={{ background: kind === "you" ? GREY.you : isClosed ? GREY.blocked : letter ? GREY.wayOut : "#ffffffd0", color: kind === "you" || letter ? "#fff" : "#333" }}>{text}</span>
            )}
          </Floor>
        )}
      </div>
    </main>
  );
}

function Way({ out, openPhoto }: { out: Help; openPhoto(photo: Blob): void }) {
  const session = useSession();
  if (out === "again") return <button className={button} onClick={session.again}>Try again</button>;
  if (out === "photo") return <TakePhoto openPhoto={openPhoto} text="Take another photo" />;
  return <Samples />;
}

function FloorPanel({ map: { sample, by, floor }, screen, newMap, reset }: { map: OpenMap; screen: ReturnType<typeof useFloorScreen>; newMap(): void; reset(): void }) {
  const session = useSession();
  const isPlan = useIsFlat();
  const { route, says, exits, step, set } = screen;
  const sign = floor!.sign;
  const isLost = floor!.plan.floor.start === null;
  return (
    <>
      {isLost ? <Says {...whereAreYou(false)} /> : route ? (
        <ol className="space-y-2 text-lg">
          {route.steps.map(({ text }, i) => (
            <li key={i} className={step === i ? "font-semibold" : ""} onMouseEnter={() => set({ step: i })} onMouseLeave={() => set({ step: null })}><b>{bigWords(text)}</b> {moreWords(text)}</li>
          ))}
        </ol>
      ) : <Says {...noWayOut(says)} />}
      <p>{NOTICES.facing}</p>
      {isPlan && <p>{NOTICES.flat}</p>}
      <button className={button} onClick={() => set({ isBlocked: !screen.isBlocked })}>{screen.isBlocked ? "Back to Exit A" : "What if it's blocked?"}</button>
      <p>{exits.map(({ letter, name, needsStairs, isTaken, isClosed }) => `Exit ${letter}${name ? `, ${name}` : ""}: ${stairsWords(needsStairs)}${isTaken ? " (this one)" : ""}${isClosed ? " closed" : ""}`).join(" / ")}</p>
      <label><input type="checkbox" checked={screen.noStairs} onChange={({ target }) => set({ noStairs: target.checked })} /> No stairs</label>
      <button className={button} onClick={() => set({ isFlat: !screen.isFlat })}>{screen.isFlat ? "Back to the floor" : "Check it against the photo"}</button>
      {screen.isTurned && <button className={button} onClick={reset}>Reset view</button>}
      {sign.unsure.length > 0 && <details><summary>{sign.unsure.length} things Gemini wasn&apos;t sure about</summary>{sign.unsure.map((note) => <p key={note}>{note}</p>)}</details>}
      {sample && by !== "live" && <button className={button} onClick={() => session.openSample(sample.id, true)}>Read it live</button>}
      {!sample && by === "known" && <button className={button} onClick={session.again}>Read it again</button>}
      <p>{sample ? `Photo: ${sample.credit.author}, ${sample.credit.license.name}. ` : ""}{by === "live" ? "Read by Gemini just now" : "Saved Gemini reading"}</p>
      <button className={button} onClick={newMap}>New map</button>
      <p>{NOTICES.practice}</p>
    </>
  );
}

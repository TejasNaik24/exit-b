"use client";

import Link from "next/link";
import { useRef } from "react";
import { useAloud } from "@/components/Aloud";
import { Credit } from "@/components/Credit";
import { Floor, type FloorHandle } from "@/components/Floor";
import { useIsFlat } from "@/components/FloorTheater";
import { useAddress, useOpenMap, useSession } from "@/components/MapSession";
import { PhotoBox } from "@/components/PhotoBox";
import { ProblemNote } from "@/components/ProblemNote";
import { Samples } from "@/components/Samples";
import { TakePhoto } from "@/components/TakePhoto";
import { useArrived } from "@/components/useArrived";
import { useFloorScreen } from "@/components/useFloorScreen";
import { useSkip } from "@/components/useSkip";
import { WaysIn } from "@/components/WaysIn";
import { aloud, stepAloud } from "@/lib/aloud";
import type { OpenMap } from "@/lib/reading/session";
import { GREY } from "@/lib/scene/look";
import { clock, countWords, doingWords, floorName, type Help, type Message, NOTICES, noWayOut, readingProblem, STEPS, unsureWords, whereAreYou } from "@/lib/words";

// Everything works here, and nothing has a look yet. That comes with the direction that gets picked.

const button = "min-h-11 border px-4 py-2 text-left";
const SLOW_MS = 60_000;

export function App() {
  const { map, isTaking } = useOpenMap();
  const { asked, newMap } = useAddress();
  if (!map) return asked ? null : <Start isTaking={isTaking} />;
  return (
    <>
      <Opened key={map.id} map={map} newMap={newMap} />
      {isTaking && <div className="fixed left-6 top-2 z-20 flex items-center gap-4 bg-white"><Taking /></div>}
      <ProblemNote />
    </>
  );
}

const Says = ({ title, text }: Pick<Message, "title" | "text">) => (
  <>
    <p className="text-2xl">{title}</p>
    <p>{text}</p>
  </>
);

function Start({ isTaking }: { isTaking: boolean }) {
  return (
    <main className="relative grid max-w-96 gap-4 bg-white p-6">
      <h1 className="text-3xl font-semibold"><Link href="/">Exit B</Link></h1>
      {isTaking ? <Taking /> : <WaysIn />}
      <p>{NOTICES.practice}</p>
    </main>
  );
}

/** On a phone, a photo needs a moment before it can be sent. */
function Taking() {
  const session = useSession();
  useAloud("Opening your photo.", "aside");
  return (
    <>
      <p>Opening your photo</p>
      <button className={button} onClick={session.cancelPhoto}>Cancel</button>
    </>
  );
}

function Opened({ map, newMap }: { map: OpenMap; newMap(): void }) {
  const session = useSession();
  const { now, parts, counts } = useArrived(map);
  const screen = useFloorScreen(map, session);
  const hand = useRef<FloorHandle>(null);
  const { stage, sample, by, photo, reading, lines } = map;
  const isReading = stage === "reading";
  const isSlow = by === "live" && isReading && !reading.error && now > SLOW_MS;
  const heard = screen.heardStep === null ? undefined : screen.directions?.steps[screen.heardStep];
  useSkip(stage !== "floor" && !reading.error, session.skip);
  useAloud(aloud(map, { counts, plan: map.floor?.plan ?? null, says: screen.says }));
  useAloud(isSlow ? NOTICES.slow : heard ? stepAloud(heard) : "", "aside");
  return (
    <main className="fixed inset-0 grid grid-cols-[360px_1fr]">
      <aside className="relative z-10 flex flex-col gap-3 overflow-auto bg-white p-6">
        <p><Link href="/">Exit B</Link></p>
        {reading.error ? (
          <>
            <Says {...readingProblem(reading.error)} />
            {readingProblem(reading.error).help.map((help) => <Way key={help} out={help} />)}
            <button className={button} onClick={newMap}>New map</button>
          </>
        ) : stage === "floor" ? (
          <FloorPanel map={map} screen={screen} newMap={newMap} reset={() => hand.current?.move("home")} />
        ) : (
          <>
            <ol>{STEPS.map((step, i) => <li key={step} aria-current={i === screen.phase ? "step" : undefined} className="aria-[current=step]:font-semibold">{step}</li>)}</ol>
            {isReading && <p className="text-2xl">{doingWords({ by, ...reading })}</p>}
            <p>{countWords(counts).map(([count, thing]) => `${count} ${thing}`).join(", ")}</p>
            {isReading && by === "live" && <p>{clock(now)}</p>}
            {isSlow && <p>{NOTICES.slow}</p>}
            <button className={button} onClick={newMap}>Cancel</button>
          </>
        )}
      </aside>
      <div className="relative">
        {stage !== "floor" && (
          <PhotoBox src={photo.src} size={photo.size} alt={sample ? `The evacuation map: ${sample.name}` : "Your photo of the evacuation map"} parts={parts} lines={lines} isShown={screen.isPhotoShown} hold={screen.holdPhoto} className="absolute inset-10">
            {({ parts, lines }) => (
              <>
                {(reading.step === "sending" || reading.step === "thinking") && lines.slice(0, 80).map(({ a, b }, i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#111" strokeWidth={2} />)}
                {parts.map(({ key, kind, points }) => {
                  const [p, q] = points;
                  if (kind === "point") return null;
                  if (kind === "map") return <polygon key={key} points={points.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke={GREY.found} strokeWidth={2} />;
                  if (kind === "hallway") return <line key={key} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={GREY.found} strokeWidth={3} />;
                  return <circle key={key} cx={p.x} cy={p.y} r={kind === "you" ? 8 : kind === "exit" ? 7 : 3.5} fill={kind === "you" ? GREY.you : kind === "exit" ? GREY.wayOut : GREY.found} stroke="#fff" strokeWidth={2} />;
                })}
              </>
            )}
          </PhotoBox>
        )}
        {screen.floor && (
          <Floor {...screen.floor} ref={hand} look={GREY} className="absolute inset-4 p-8 pt-12 data-asking:cursor-crosshair">
            {({ text, kind, isClosed, letter }) => (
              <span className="block rounded-sm px-1.5 py-0.5 text-xs" style={{ background: kind === "you" ? GREY.you : isClosed ? GREY.blocked : letter ? GREY.wayOut : "#ffffffd0", color: kind === "you" || letter ? "#fff" : "#333" }}>{text}</span>
            )}
          </Floor>
        )}
      </div>
    </main>
  );
}

function Way({ out }: { out: Help }) {
  const session = useSession();
  if (out === "again") return <button className={button} onClick={session.again}>Try again</button>;
  if (out === "photo") return <TakePhoto className={button}>Take another photo</TakePhoto>;
  return <Samples className={button} />;
}

function FloorPanel({ map: { sample, by, floor }, screen, newMap, reset }: { map: OpenMap; screen: ReturnType<typeof useFloorScreen>; newMap(): void; reset(): void }) {
  const session = useSession();
  const isPlan = useIsFlat();
  const { directions, says, set } = screen;
  const { floorLabel, unsure } = floor!.sign;
  return (
    <>
      {floorName(floorLabel) && <p>{floorName(floorLabel)}</p>}
      {directions?.lead && <p>{directions.lead}</p>}
      {screen.isLost ? (
        <>
          <p className="text-2xl">{whereAreYou(false).title}</p>
          <p className="pointer-coarse:hidden">{whereAreYou(false).text}</p>
          <p className="not-pointer-coarse:hidden">{whereAreYou(true).text}</p>
        </>
      ) : directions ? (
        <ol className="grid gap-1 text-lg">
          {directions.steps.map(({ big, more }, i) => (
            <li key={i}><button {...screen.stepProps(i)} className={`min-h-11 w-full text-left ${screen.step === i ? "bg-neutral-200" : ""}`}><b>{big}</b> {more}</button></li>
          ))}
        </ol>
      ) : <Says {...noWayOut(says)} />}
      {directions && directions.steps.length > 1 && <p>{NOTICES.facing}</p>}
      {screen.standElsewhere && <button className={button} onClick={screen.standElsewhere}>I’m somewhere else</button>}
      {isPlan && <p>{NOTICES.flat}</p>}
      {screen.block && <button className={button} onClick={() => set({ isBlocked: !screen.isBlocked })}>{screen.block}</button>}
      <ul>
        {screen.exits.map(({ id, words, name, note, isTaken, isClosed }) => <li key={id} aria-current={isTaken || undefined} className="aria-current:font-semibold">{words}{name && `, ${name}`}: {isClosed ? "Closed" : note}</li>)}
      </ul>
      <label><input type="checkbox" role="switch" checked={screen.noStairs} onChange={({ target }) => set({ noStairs: target.checked })} /> No stairs</label>
      <button className={button} onClick={() => set({ isFlat: !screen.isFlat })}>{screen.isFlat ? "Back to the floor" : "Check it against the photo"}</button>
      {screen.isTurned && <button className={button} onClick={reset}>Reset view</button>}
      {unsure.length > 0 && <details><summary>{unsureWords(unsure.length)}</summary>{unsure.map((note) => <p key={note}>{note}</p>)}</details>}
      {sample && by !== "live" && <button className={button} onClick={() => session.openSample(sample.id, true)}>Read it live</button>}
      {!sample && by === "known" && <button className={button} onClick={session.again}>Read it again</button>}
      <p>{by === "live" ? "Read by Gemini just now" : "Saved Gemini reading"}</p>
      {sample && <p><Credit {...sample} /></p>}
      <button className={button} onClick={newMap}>New map</button>
      <p>{NOTICES.practice}</p>
    </>
  );
}

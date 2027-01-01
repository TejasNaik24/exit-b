"use client";

import Link from "next/link";
import { useState } from "react";
import { useAloud } from "@/components/Aloud";
import { Credit } from "@/components/Credit";
import { Floor } from "@/components/Floor";
import { ProblemNote } from "@/components/ProblemNote";
import { Samples } from "@/components/Samples";
import { ChoosePhoto, TakePhoto } from "@/components/TakePhoto";
import { useFirstFlip } from "@/components/useFirstFlip";
import { useIsReached } from "@/components/useIsReached";
import { type SampleFloor, useSampleFloor } from "@/components/useSampleFloor";
import { directionsAloud } from "@/lib/aloud";
import { findSample, SAMPLES } from "@/lib/samples";
import type { Answers } from "@/lib/samples.server";
import { GREY } from "@/lib/scene/look";
import { NOTICES, noWayOut } from "@/lib/words";
import { HowItWorks } from "./HowItWorks";

// Everything works here, and nothing has a look yet. That comes with the direction that gets picked.
// A section either shows the floor behind it, and then it stays still, or it's solid and slides over it. So the floor never lags behind the page.

const button = "min-h-11 border px-4 py-2 text-left";
const sheet = "relative -mt-[100vh] grid min-h-screen content-center gap-4 bg-white p-6";

/** `answers`: the directions come with the page, so nobody waits for them. */
export function Home({ answers }: { answers: Record<"hotel" | "office", Answers> }) {
  const hotel = useSampleFloor("hotel");
  const [map, holdMap] = useState<Element | null>(null);
  const [story, holdStory] = useState<Element | null>(null);
  const [honest, holdHonest] = useState<Element | null>(null);
  const isInStory = useIsReached(story);
  const take = (
    <>
      <TakePhoto className={button}>Take a photo</TakePhoto>
      <ChoosePhoto className={button}>Choose a photo</ChoosePhoto>
      <p className="not-pointer-coarse:hidden">{NOTICES.photo}</p>
    </>
  );
  const { photo } = findSample("hotel")!;
  const nothing = noWayOut({ isBlocked: false, noStairs: false });
  return (
    <>
      <header className="fixed inset-x-0 top-0 z-20 flex items-center justify-between bg-white px-6 py-2">
        <Link href="/" className="text-xl font-semibold">Exit B</Link>
        <TakePhoto className={button}>Take a photo</TakePhoto>
      </header>
      <main>
        <Top hotel={hotel} answers={answers.hotel} isOn={!isInStory} isCovered={useIsReached(map, "top")}>{take}</Top>
        <section ref={holdMap} className={sheet}>
          <h2 className="text-3xl">You’ve walked past this map</h2>
          <p>It hangs in a hotel in Japan. It shows 26 doors, two ways out, and a small red triangle where you stand.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- The 3D floor needs exactly this file. */}
          <img src={photo.src} width={photo.width} height={photo.height} alt="A photo of an evacuation map on a wall" className="h-[60vh] w-auto" />
        </section>
        <HowItWorks ref={holdStory} hotel={hotel} answers={answers} isOn={isInStory} isCovered={useIsReached(honest, "top")} />
        <section ref={holdHonest} className={sheet}>
          <h2 className="text-3xl">It never makes one up</h2>
          <p>If the map shows no way out, this is what you read:</p>
          <p className="text-xl">{nothing.title} {nothing.text}</p>
          <p>Gemini can misread a map. So you can hold the floor against your photo, and you see what it wasn’t sure about.</p>
          <p>{NOTICES.practice}</p>
          <p>{NOTICES.photo}</p>
        </section>
        <section className="relative grid gap-4 bg-white p-6">
          <h2 className="text-3xl">Find the map in your hallway</h2>
          {take}
          <p>No map nearby? Open one of these.</p>
          <Samples className={button} />
        </section>
      </main>
      <footer className="relative grid gap-1 bg-white p-6">
        {SAMPLES.map(({ id, name, credit }) => <p key={id}>{name}. <Credit credit={credit} /></p>)}
        <p><a href="https://github.com/TejasNaik24/exit-b">Code on GitHub</a></p>
        <p>Built with Gemini</p>
      </footer>
      <ProblemNote />
    </>
  );
}

type TopProps = { hotel: SampleFloor | null; answers: Answers; isOn: boolean; isCovered: boolean; children: React.ReactNode };

/** What Exit B does, and next to it the real thing: a photo that becomes a floor. */
function Top({ hotel, answers, isOn, isCovered, children }: TopProps) {
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [show, setShow] = useState<"photo" | "build" | "floor">("photo");
  const { says, isBlocked, isTheirs, button: block, floor: { onBuilt, ...flip } } = useFirstFlip(false, !isCovered);
  const { photo } = findSample("hotel")!;
  const directions = says.isBlocked ? answers.blocked : answers.normal;
  useAloud(isTheirs ? directionsAloud(isBlocked ? answers.blocked : answers.normal, { isBlocked, noStairs: false }) : "");
  /** It stays behind the next section while that slides over it. So the Tab key could go to buttons nobody sees. */
  const comeBack = ({ target }: React.FocusEvent) => {
    if (scrollY > 0 && target.matches(":focus-visible")) scrollTo({ top: 0 });
  };
  return (
    <section className="h-[200vh]" onFocus={comeBack}>
      <div className="sticky top-0 grid h-screen grid-cols-[360px_1fr]">
        <div className="grid content-center gap-4 p-6">
          <h1 className="text-4xl font-semibold">Snap the evacuation map on the wall and see the way out.</h1>
          <p>And if it’s blocked, another way out.</p>
          {children}
          <p>{NOTICES.practice}</p>
          <p>No map nearby? Open one of these.</p>
          <Samples className={button} />
        </div>
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- The 3D floor needs exactly this file. */}
          <img ref={holdPhoto} fetchPriority="high" src={photo.src} width={photo.width} height={photo.height} alt="A photo of an evacuation map on a wall" className="relative -z-1 ml-auto mr-6 mt-20 w-2/5" />
          {isOn && hotel && photoAt && (
            <Floor plan={hotel.plan} photo={hotel.photo} light={hotel.light} look={GREY} show={show} photoAt={photoAt} isCovered={isCovered} className="absolute inset-4 top-40 p-8" onReady={() => setShow((now) => (now === "photo" ? "build" : now))} onBuilt={() => { setShow("floor"); onBuilt(); }} {...flip}>
              {({ text, kind, letter, isClosed }) => <span className="block rounded-sm px-1.5 py-0.5 text-xs text-white" style={{ background: kind === "you" ? GREY.you : isClosed ? GREY.blocked : letter ? GREY.wayOut : "#555" }}>{text}</span>}
            </Floor>
          )}
          {show === "floor" && directions && (
            <div className="absolute bottom-6 left-6 grid justify-items-start gap-2">
              <p>{directions.lead} <b className="text-3xl">{directions.steps[0].big}</b></p>
              <button className={`${button} bg-white data-down:bg-neutral-200`} {...block} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Floor } from "@/components/Floor";
import { useOpenPhoto } from "@/components/MapSession";
import { TakePhoto } from "@/components/TakePhoto";
import { useCaughtPhotos } from "@/components/useCaughtPhotos";
import { useFirstFlip } from "@/components/useFirstFlip";
import { type SampleFloor, useSampleFloor } from "@/components/useSampleFloor";
import { findSample, SAMPLES } from "@/lib/samples";
import { GREY } from "@/lib/scene/look";
import { bigWords, leadsTo, NOTICES, noWayOut } from "@/lib/words";
import { HowItWorks } from "./HowItWorks";
import { ProblemNote } from "./ProblemNote";

// Everything works here, and nothing has a look yet. That comes with the direction that gets picked.
// A section either shows the floor behind it, and then it stays still, or it's solid and slides over it. So the floor never lags behind the page.

const button = "min-h-11 border px-4 py-2 text-left";
const sheet = "relative -mt-[100vh] grid min-h-screen content-center gap-4 bg-white p-6";

export function Home() {
  const openPhoto = useOpenPhoto();
  const isOver = useCaughtPhotos(openPhoto);
  const hotel = useSampleFloor("hotel");
  const [story, holdStory] = useState<Element | null>(null);
  const isInStory = useIsReached(story);
  const take = <TakePhoto onPhoto={openPhoto} className={button}>Take a photo</TakePhoto>;
  const { photo } = findSample("hotel")!;
  const nothing = noWayOut({ isBlocked: false, noStairs: false });
  return (
    <>
      <header className="fixed inset-x-0 top-0 z-20 flex items-center justify-between bg-white px-6 py-2">
        <Link href="/" className="text-xl font-semibold">Exit B</Link>
        {take}
      </header>
      <main>
        <Top hotel={hotel} isOn={!isInStory}>{take}</Top>
        <section className={sheet}>
          <h2 className="text-3xl">You’ve walked past this map</h2>
          <p>It hangs in a hotel in Japan. It shows 26 doors, two ways out, and a small red triangle where you stand.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- The 3D floor needs exactly this file. */}
          <img src={photo.src} width={photo.width} height={photo.height} alt="A photo of an evacuation map on a wall" className="h-[60vh] w-auto" />
        </section>
        <HowItWorks ref={holdStory} hotel={hotel} isOn={isInStory} />
        <section className={sheet}>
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
          <Samples />
        </section>
      </main>
      <footer className="relative grid gap-1 bg-white p-6">
        {SAMPLES.map(({ id, name, credit: { author, source, license, changes } }) => (
          <p key={id}>{name}: photo by <a href={source}>{author}</a>, <a href={license.url}>{license.name}</a>, {changes}</p>
        ))}
        <p><a href="https://github.com/TejasNaik24/exit-b">Code on GitHub</a></p>
        <p>Built with Gemini</p>
      </footer>
      <ProblemNote />
      {isOver && <p className="pointer-events-none fixed inset-0 z-30 grid place-items-center bg-white/90 text-4xl">Drop it anywhere</p>}
    </>
  );
}

/** What Exit B does, and next to it the real thing: a photo that becomes a floor. */
function Top({ hotel, isOn, children }: { hotel: SampleFloor | null; isOn: boolean; children: React.ReactNode }) {
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [show, setShow] = useState<"photo" | "build" | "floor">("photo");
  const { says, floor: { onBuilt, ...flip } } = useFirstFlip();
  const { photo } = findSample("hotel")!;
  const { a, b } = hotel?.plan.ways ?? {};
  const route = says.isBlocked ? b : a;
  return (
    <section className="h-[200vh]">
      <div className="sticky top-0 grid h-screen grid-cols-[360px_1fr]">
        <div className="grid content-center gap-4 p-6">
          <h1 className="text-4xl font-semibold">Snap the evacuation map on the wall. See the way out.</h1>
          <p>And another one when it’s blocked.</p>
          {children}
          <p>{NOTICES.practice}</p>
          <Samples />
        </div>
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- The 3D floor needs exactly this file. */}
          <img ref={holdPhoto} src={photo.src} width={photo.width} height={photo.height} alt="A photo of an evacuation map on a wall" className="relative -z-1 ml-auto mr-6 mt-20 w-2/5" />
          {isOn && hotel && photoAt && (
            <Floor plan={hotel.plan} photo={hotel.photo} light={hotel.light} look={GREY} show={show} photoAt={photoAt} className="absolute inset-4 top-40 p-8" onReady={() => setShow((now) => (now === "photo" ? "build" : now))} onBuilt={() => { setShow("floor"); onBuilt(); }} {...flip}>
              {({ text, kind, letter, isClosed }) => <span className="block rounded-sm px-1.5 py-0.5 text-xs text-white" style={{ background: kind === "you" ? GREY.you : isClosed ? GREY.blocked : letter ? GREY.wayOut : "#555" }}>{text}</span>}
            </Floor>
          )}
          {show === "floor" && route && <p className="absolute bottom-6 left-6">{leadsTo(says.isBlocked ? "B" : "A")} <b className="text-3xl">{bigWords(route.steps[0].text)}</b></p>}
        </div>
      </div>
    </section>
  );
}

const Samples = () => (
  <>
    <p>No map nearby? Open one of these.</p>
    {SAMPLES.map(({ id, name }) => <Link key={id} href={`/map?sample=${id}`} className={button}>{name}</Link>)}
  </>
);

/** Whether the page has been scrolled so far that an element is in view, or past it. */
function useIsReached(element: Element | null): boolean {
  const [isReached, setIsReached] = useState(false);
  useEffect(() => {
    if (!element) return;
    const watcher = new IntersectionObserver(([{ isIntersecting }]) => setIsReached(isIntersecting), { rootMargin: "1000000px 0px 0px" });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [element]);
  return isReached;
}

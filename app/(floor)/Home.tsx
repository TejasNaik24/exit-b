"use client";

import { type CSSProperties, useState, useSyncExternalStore } from "react";
import { Logo } from "@/components/daylight/parts";
import { useCut } from "@/components/daylight/useCut";
import { GATE_ORDER, useGate } from "@/components/daylight/useGate";
import { Wall } from "@/components/daylight/Wall";
import { Credit } from "@/components/Credit";
import { ProblemNote } from "@/components/ProblemNote";
import { Samples } from "@/components/Samples";
import { ChoosePhoto, TakePhoto } from "@/components/TakePhoto";
import { useIsReached } from "@/components/useIsReached";
import { useSampleFloor } from "@/components/useSampleFloor";
import { findSample, SAMPLES } from "@/lib/samples";
import type { Answers } from "@/lib/samples.server";
import { NOTICES, noWayOut } from "@/lib/words";
import { HowItWorks } from "./HowItWorks";
import { Top } from "./Top";

// The light tells the story. The map that nobody reads hangs in the shade. While Gemini reads it, a door opens beside it. Then light comes
// out of the exits. Where there's no way out there's no light, and at the end a door stands wide open.
//
// A section either shows the floor behind it, and then it stays still, or it's a wall that slides over it. So the floor never lags behind the page.

/** `answers`: the directions come with the page, so nobody waits for them. */
export function Home({ answers }: { answers: Record<"hotel" | "office", Answers> }) {
  const hotel = useSampleFloor("hotel");
  const [map, holdMap] = useState<Element | null>(null);
  const [story, holdStory] = useState<Element | null>(null);
  const [honest, holdHonest] = useState<Element | null>(null);
  const isInStory = useIsReached(story, 1.1); // While the wall in front of both still covers everything.
  const [isLit, setIsLit] = useState(false);
  const [isPhoto, setIsPhoto] = useState(true);
  useCut(!isInStory ? "top" : isPhoto ? "all" : "floor");
  const { photo, cut } = findSample("hotel")!;
  const nothing = noWayOut({ isBlocked: false, noStairs: false });
  return (
    <div className="home">
      <Nav isLit={isLit} />
      <main>
        <Top hotel={hotel} answers={answers.hotel} isOn={!isInStory} isCovered={useIsReached(map, 0)} isLit={isLit} onLit={() => setIsLit(true)} />
        <section ref={holdMap} className="page cover passed">
          <div className="wall" />
          <div className="whole" style={{ "--ratio": photo.width / photo.height, "--cut": cut } as CSSProperties}>
            {/* eslint-disable-next-line @next/next/no-img-element -- The 3D floor needs exactly this file. */}
            <img src={photo.src} width={photo.width} height={photo.height} alt="An evacuation map on the wall of a hotel, with room numbers, a legend in Japanese and English, and small arrows at two exits" />
          </div>
          <div className="shade" aria-hidden />
          <div className="pair">
            <h2>You’ve walked past this map.</h2>
            <p>It hangs in a hotel in Japan. It shows 26 doors, two ways out, and a small red triangle where you stand.</p>
          </div>
        </section>
        <HowItWorks hold={holdStory} hotel={hotel} answers={answers} isOn={isInStory} isCovered={useIsReached(honest, 0)} isPhoto={isPhoto} onPhoto={setIsPhoto} />
        <section ref={holdHonest} className="page cover honest" data-dark>
          <div className="wall" />
          <div className="shade" aria-hidden />
          <div className="pair">
            <div>
              <h2>It never makes one up.</h2>
              <p>If the map shows no way out, this is what you read:</p>
            </div>
            <div className="says">
              <span className="doorway" aria-hidden><i /></span>
              <p><b>{nothing.title}</b> {nothing.text}</p>
            </div>
          </div>
          <div className="pair">
            <p>Gemini can misread a map. So you can hold the floor against your photo, and you see what it wasn’t sure about.</p>
            <div className="plain">
              <p>{NOTICES.practice}</p>
              <p>{NOTICES.photo}</p>
            </div>
          </div>
        </section>
        <Last />
      </main>
      <ProblemNote />
    </div>
  );
}

const onScroll = (run: () => void) => {
  addEventListener("scroll", run, { passive: true });
  return () => removeEventListener("scroll", run);
};

/** It stays at the top. As soon as something can slide under it, it's a strip of wall. */
function Nav({ isLit }: { isLit: boolean }) {
  const isMoved = useSyncExternalStore(onScroll, () => scrollY > 4, () => false);
  return (
    <header className="nav" data-moved={isMoved || undefined} data-lit={isLit || undefined}>
      <Logo />
      <TakePhoto className="plate">Take a photo</TakePhoto>
    </header>
  );
}

/** The way out of this page: a door opens, and what you can do next stands in its light. */
function Last() {
  const [door, holdDoor] = useState<Element | null>(null);
  const isOpen = useIsReached(door, 0.7);
  const { holdGate, holdWords, lamps } = useGate(isOpen);
  return (
    <section className="page cover last">
      <div className="wall" />
      <Wall lamps={lamps} order={GATE_ORDER} />
      <span ref={holdDoor} className="gate"><span ref={holdGate} className="doorway" data-open={isOpen || undefined} aria-hidden><i /></span></span>
      <div ref={holdWords} className="next">
        <h2 data-box>Find the map in <br />your hallway.</h2>
        <div data-box className="help">
          <TakePhoto className="slab">Take a photo</TakePhoto>
          <ChoosePhoto className="plate">Choose a photo</ChoosePhoto>
        </div>
        <div data-box className="samples">
          <h3>No map nearby? Open one of these.</h3>
          <Samples />
        </div>
      </div>
      <footer className="fine links">
        {SAMPLES.map(({ id, name, credit }) => <p key={id}>{name}: <Credit credit={credit} /></p>)}
        <p className="made"><a href="https://github.com/TejasNaik24/exit-b">Code on GitHub</a> <span>Built with Gemini</span></p>
      </footer>
    </section>
  );
}

import { type Ref, useEffect, useEffectEvent, useRef, useState } from "react";
import { Credit } from "@/components/Credit";
import { Arrow, Logo, Mixed, pointsRight } from "@/components/daylight/parts";
import { useIsFlat } from "@/components/FloorTheater";
import { useSession } from "@/components/MapSession";
import type { useFloorScreen } from "@/components/useFloorScreen";
import { type Direction, type Directions, directionsOf } from "@/lib/directions";
import { sideOf } from "@/lib/floor/ahead";
import { exitChoices } from "@/lib/floor/exits";
import type { OpenMap } from "@/lib/reading/session";
import { blockWords, CANT_USE_STAIRS, floorName, NOTICES, noWayOut, unsureWords, WALK, whereAreYou } from "@/lib/words";

type Screen = ReturnType<typeof useFloorScreen>;
type Floor = NonNullable<OpenMap["floor"]>;
type Props = { map: OpenMap; screen: Screen; /** Everything that has to stay clear of the building. */ holdWords: Ref<HTMLElement>; newMap(): void; reset(): void };

/** The power is out. The building fills the window, and the words stand where it leaves room. */
export function NightScreen({ map, screen, holdWords, newMap, reset }: Props) {
  const isPlan = useIsFlat();
  const { sample, floor, photo } = map;
  const label = floorName(floor!.sign.floorLabel);
  const { isWalking, isLost } = screen;
  return (
    <>
      <header className="n-top" data-over={isWalking || undefined}>
        <Logo />
        {(sample || label) && <p>{[sample?.name, label].filter(Boolean).join(", ")}</p>}
        {isWalking && <p className="n-note">{WALK.note}</p>}
        {screen.isTurned && !isWalking && <button type="button" className="n-word" onClick={reset}>Reset view</button>}
        <More map={map} screen={screen} newMap={newMap} />
      </header>

      <section ref={holdWords} className="n-words" data-steps={mostSteps(floor!.plan)}>
        {screen.directions ? <Steps screen={screen} directions={screen.directions} /> : <None screen={screen} />}
        <div className="n-controls">
          <button type="button" className="n-button" data-main disabled={!screen.block} onClick={() => screen.set({ isBlocked: !screen.isBlocked })}>{screen.block ?? blockWords(false)}</button>
          {!isPlan && <button type="button" className="n-button" disabled={!isWalking && (isLost || !screen.directions)} onClick={() => screen.walk(!isWalking)}>{isWalking ? WALK.end : WALK.start}</button>}
          <label className="n-button n-switch">
            <input type="checkbox" role="switch" checked={screen.noStairs} onChange={({ target }) => screen.set({ noStairs: target.checked })} />
            <i aria-hidden />
            {CANT_USE_STAIRS}
          </label>
        </div>
      </section>

      <div className="n-bottom">
        <p>{NOTICES.practice}</p>
        {isPlan && <p>{NOTICES.flat}</p>}
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element -- It may be someone's own photo, which never leaves this browser. */}
      {screen.isFlat && <figure className="n-photo"><img src={photo.src} alt="The photo of the map" /><button type="button" className="n-button" onClick={() => screen.set({ isFlat: false })}>Back to the floor</button></figure>}
    </>
  );
}

/** So the block with the words always has the same height, and nothing jumps when the way changes. */
const mostSteps = (plan: Floor["plan"]) =>
  Math.max(1, ...[false, true].flatMap((noStairs) => [false, true].map((isBlocked) => directionsOf(plan, { isBlocked, noStairs })?.steps.length ?? 1)));

/** The next move in big words, and the others below it. Each one stays the same button when it gets big, so it keeps the focus. */
function Steps({ screen, directions: { lead, steps } }: { screen: Screen; directions: Directions }) {
  const { isAlong, isBack, isWalking, picked, walkedStep } = screen;
  const now = isBack ? -1 : Math.min((isWalking ? walkedStep : picked) ?? 0, steps.length - 1);
  /** The old way is still there for a moment after someone says they can't use stairs. Then nothing may say "Take the stairs". */
  const moreOf = ({ more }: Direction) => (screen.noStairs && !screen.says.noStairs ? "" : more);
  return (
    <div className="n-move" data-stale={screen.isChanging || undefined}>
      <div className="n-lead"><h1>{lead ?? <span className="sr-only">Your way out</span>}</h1>{!isWalking && steps.length > 1 && <p>{NOTICES.facing}</p>}</div>
      {isBack && <div className="n-now"><p className="n-big"><Arrow turn="around" /><span>{WALK.back.big}</span></p><p className="n-more">{WALK.back.more}</p></div>}
      <ol className="steps">
        {steps.map((step, i) => {
          const isNow = i === now;
          const isOn = isNow && isAlong; // The turn is behind them.
          const [turn, big, after] = isOn ? ["straight" as const, WALK.on, null] : [step.turn, step.big, step.after];
          const isThere = step.turn === "arrive";
          return (
            <li key={i} className={isNow ? "n-now" : undefined} data-past={i < now || undefined}>
              <button {...screen.stepProps(i)} type="button" className={isNow ? "n-big" : "n-small"} data-lit={screen.step === i || undefined} data-long={big.length > 15 || undefined}>
                {!(isNow && pointsRight(turn)) && <Arrow turn={turn} isMirrored={turn === "around" && isOverRight(screen, i)} />}
                <span>{big}{!isNow && after && <> {after}</>}{!isNow && isThere && moreOf(step) && <>. {moreOf(step)}</>}</span>
                {isNow && pointsRight(turn) && <Arrow turn={turn} />}
                {!isNow && !isThere && moreOf(step) && <span className="sr-only">. {moreOf(step)}</span>}
              </button>
              {isNow && <p className="n-more">{[after, moreOf(step)].filter(Boolean).join(". ")}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Whether you turn around over your right side. */
const isOverRight = ({ route, line }: Screen, step: number) => sideOf(route?.steps[step], line, line?.stretches[step][0] ?? 0) === "right";

/** The map doesn't say where you are, or it shows no way out like that. Then no light is on. */
function None({ screen: { isLost, isFlat, says } }: { screen: Screen }) {
  const { title, text } = isLost ? whereAreYou(false, isFlat) : noWayOut(says);
  return (
    <div className="n-move n-none">
      <h1>{title}</h1>
      {isLost ? <><p className="pointer-coarse:hidden">{text}</p><p className="not-pointer-coarse:hidden">{whereAreYou(true, isFlat).text}</p></> : <p>{text}</p>}
    </div>
  );
}

/** Everything that isn't about getting out. It opens from one quiet word. */
function More({ map: { sample, by, floor }, screen, newMap }: Pick<Props, "map" | "screen" | "newMap">) {
  const session = useSession();
  const [isOpen, open] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const leave = useEffectEvent((event: Event) => {
    if (!isOpen) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
      button.current?.focus();
    } else if (place.current?.contains(event.target as Node)) return;
    open(false);
  });
  useEffect(() => {
    const on = (event: Event) => leave(event);
    addEventListener("keydown", on);
    addEventListener("pointerdown", on);
    return () => {
      removeEventListener("keydown", on);
      removeEventListener("pointerdown", on);
    };
  }, []);
  const then = (run: () => void) => () => {
    open(false);
    run();
  };
  const { unsure } = floor!.sign;
  const exits = screen.exits.length > 0 ? screen.exits : exitChoices(floor!.plan, { isBlocked: false, noStairs: false, isClosed: false });
  return (
    <div ref={place} className="n-rest">
      <button ref={button} type="button" className="n-word" aria-expanded={isOpen} aria-controls="more" onClick={() => open(!isOpen)}>{isOpen ? "Close" : "More"}</button>
      {isOpen && (
        <div id="more" className="n-more-about">
          <button type="button" className="n-word" onClick={then(() => screen.set({ isFlat: true }))}>Check it against the photo</button>
          {screen.standElsewhere && <button type="button" className="n-word" onClick={then(screen.standElsewhere)}>I’m somewhere else</button>}
          {sample && by !== "live" && <button type="button" className="n-word" onClick={then(() => session.openSample(sample.id, true))}>Read it live</button>}
          {!sample && by === "known" && <button type="button" className="n-word" onClick={then(session.again)}>Read it again</button>}
          <button type="button" className="n-word" onClick={newMap}>New map</button>
          <p>{exits.map(({ id, words, note }) => <span key={id}>{words}: {note}</span>)}</p>
          {unsure.length > 0 && <div><h2>{unsureWords(unsure.length)}</h2><ul>{unsure.map((text) => <li key={text}><Mixed text={text} /></li>)}</ul></div>}
          <p>{by === "live" ? "Read by Gemini just now." : "Saved Gemini reading."}</p>
          {sample && <p className="links"><Credit {...sample} /></p>}
        </div>
      )}
    </div>
  );
}

/** What stands on the floor itself. In 3D, the signs over the exits are part of the building. */
export const NightTag = ({ text, kind, letter, isOn }: { text: string; kind: string; letter: "A" | "B" | null; isOn: boolean }) => <span className="n-tag" data-kind={kind} data-on={(letter !== null && isOn) || undefined}>{text}</span>;

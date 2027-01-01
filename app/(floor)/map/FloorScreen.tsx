import { type CSSProperties, type RefCallback, useEffect, useEffectEvent, useState } from "react";
import { Hallway } from "@/components/daylight/Hallway";
import { Arrow, Lead, Logo, Mixed, Opener, pointsRight, Quiet, Switch, Ways } from "@/components/daylight/parts";
import { useIsFlat } from "@/components/FloorTheater";
import { useSession } from "@/components/MapSession";
import type { useFloorScreen } from "@/components/useFloorScreen";
import type { Direction, Directions } from "@/lib/directions";
import { aheadOf, type HallwayView, sideOf } from "@/lib/floor/ahead";
import { type ExitChoice, exitChoices } from "@/lib/floor/exits";
import type { PassedDoor } from "@/lib/floor/passed";
import type { Rect } from "@/lib/floor/types";
import type { OpenMap } from "@/lib/reading/session";
import { besidesDoors, CANT_USE_STAIRS, floorName, NOTICES, noWayOut, unsureWords, whereAreYou } from "@/lib/words";
import { Bottom } from "./Bottom";

type Screen = ReturnType<typeof useFloorScreen>;

// In pixels of the drawing, which is 1440 x 900.
const WIDE = 400;
const BIG = 80;
const LEAST = 42; // Longer words take two lines instead of getting smaller.
/** About how wide words are, for every pixel of their size. And the arrow, with the gap next to it. */
const LETTER = 0.46;
const ARROW = 1.1;

const wideOf = (words: string, hasArrow: boolean) => LETTER * words.length + (hasArrow ? ARROW : 0);
/** As big as the column allows. */
const sizeOf = (words: string, hasArrow: boolean) => Math.max(LEAST, Math.min(BIG, WIDE / wideOf(words, hasArrow)));

/** Everything that has to stand in the light when this is the way: first of all the next move. Then where it leads, the view down the hallway, the other steps and the button. */
export function litBy({ lead, steps }: Directions, p: number): Rect[] {
  const small = Math.max(20, 16 / p); // Small words stop getting smaller at 16 pixels.
  const row = Math.max(44, 44 / p);
  const isThere = steps[0].turn === "arrive";
  const longest = Math.max(NOTICES.facing.length, ...steps.map(({ big, more }, i) => (i === steps.length - 1 ? `${big}. ${more}` : big).length));
  return [
    { x: 24, y: 156, width: 64 + Math.min(WIDE, sizeOf(steps[0].big, !isThere) * wideOf(steps[0].big, !isThere)), height: 96 },
    { x: 48, y: 86, width: 44 + small * LETTER * (lead?.length ?? 0), height: 70 },
    { x: 32, y: 260, width: 416, height: 400 },
    { x: 24, y: 740 - row * (steps.length - 1), width: 64 + small * LETTER * longest, height: row * (steps.length - 1) },
    { x: 48, y: 762, width: 330, height: 80 },
  ].map(({ x, y, width, height }) => ({ x: x * p, y: y * p, width: width * p, height: height * p }));
}

type Props = { map: OpenMap; screen: Screen; /** The words in the header that stand in the light. */ holdName: RefCallback<HTMLElement>; newMap(): void; reset(): void };

/** The next move and everything after it stand in the light. What you can change waits in the shade. */
export function FloorScreen({ map: { sample, by, floor }, screen, holdName, newMap, reset }: Props) {
  const session = useSession();
  const isPlan = useIsFlat();
  const [isAsked, ask] = useState(false);
  const { floorLabel, unsure } = floor!.sign;
  const close = useEffectEvent((event: KeyboardEvent) => { if (event.key === "Escape") ask(false); });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => close(event);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <header className="header">
        <div ref={holdName} className="name">
          <Logo />
          {(sample || floorName(floorLabel)) && <p className="place">{sample?.name}{floorName(floorLabel) && <span>{floorName(floorLabel)}</span>}</p>}
        </div>
        <p>{by === "live" ? "Read by Gemini just now" : "Saved Gemini reading"}</p>
        {unsure.length > 0 && <Opener isOpen={isAsked} aria-controls="doubts" onClick={() => ask(!isAsked)}>{unsureWords(unsure.length)}</Opener>}
        {screen.standElsewhere && <Quiet onClick={screen.standElsewhere}>I’m somewhere else</Quiet>}
        {sample && by !== "live" && <Quiet onClick={() => session.openSample(sample.id, true)}>Read it live</Quiet>}
        {!sample && by === "known" && <Quiet onClick={session.again}>Read it again</Quiet>}
        <Quiet onClick={newMap}>New map</Quiet>
      </header>

      <section className="move">
        {screen.directions ? <Steps screen={screen} directions={screen.directions} /> : <None screen={screen} />}
        {isAsked ? <ul id="doubts" className="doubts">{unsure.map((text) => <li key={text}><Mixed text={text} /></li>)}</ul> : <View screen={screen} plan={floor!.plan} />}
        {screen.block && <button type="button" className="slab" onClick={() => screen.set({ isBlocked: !screen.isBlocked })}>{screen.block}</button>}
      </section>

      <div className="corner">
        {isPlan && <p>{NOTICES.flat}</p>}
        {screen.isTurned && <button type="button" className="plate" onClick={reset}>Reset view</button>}
      </div>

      <div className="shelf">
        <Exits screen={screen} plan={floor!.plan} />
        <Switch isOn={screen.noStairs} set={(noStairs) => screen.set({ noStairs })}>{CANT_USE_STAIRS}</Switch>
        <button type="button" className="plate" onClick={() => screen.set({ isFlat: !screen.isFlat })}>{screen.isFlat ? "Back to the floor" : "Check it against the photo"}</button>
      </div>
      <Bottom sample={sample} />
    </>
  );
}

/** The map doesn't say where you are, or it shows no way out like that. No light comes from anywhere. */
function None({ screen: { isLost, isFlat, says } }: { screen: Screen }) {
  const { title, text } = isLost ? whereAreYou(false, isFlat) : noWayOut(says);
  return (
    <div className="none">
      <h1>{title}</h1>
      {isLost ? <><p className="pointer-coarse:hidden">{text}</p><p className="not-pointer-coarse:hidden">{whereAreYou(true, isFlat).text}</p></> : <p>{text}</p>}
    </div>
  );
}

/**
 * Where it leads, and all the steps in order. The one you're at is big, with the view down its hallway below it. Then come the others.
 * Each step stays the same button when it gets big, so it keeps the focus. Point at one, and its stretch lights up on the floor.
 */
function Steps({ screen, directions: { letter, lead, steps } }: { screen: Screen; directions: Directions }) {
  const now = Math.min(screen.picked ?? 0, steps.length - 1);
  /** The old way is still there for a moment after someone says they can't use stairs. Then nothing may say "Take the stairs". */
  const moreOf = ({ more }: Direction) => (screen.noStairs && !screen.says.noStairs ? "" : more);
  return (
    <>
      <h1 className="why">{lead ? <Lead words={lead} letter={letter} /> : <span className="sr-only">Your way out</span>}</h1>
      <p className="facing" data-off={now > 0 || steps.length === 1 || undefined}>{steps.length > 1 && NOTICES.facing}</p>
      <ol className="steps" data-stale={screen.isChanging || undefined}>
        {steps.map((step, i) => {
          const isNow = i === now;
          const { turn, big, after } = step;
          const isThere = turn === "arrive";
          const beside = besidesDoors(moreOf(step));
          const size = sizeOf(big, !isThere);
          return (
            <li key={i} data-now={isNow || undefined}>
              <button {...screen.stepProps(i)} type="button" className={isNow ? "big" : "small"} data-lit={screen.step === i || undefined} data-long={size === LEAST || undefined} style={{ "--size": size } as CSSProperties}>
                <b className="key" aria-hidden>{i + 1}</b>
                {isNow && !pointsRight(turn) && <Arrow turn={turn} isMirrored={turn === "around" && isOverRight(screen, i)} />}
                <span>{big}</span>
                {!isNow && after && <i className="after">{after}</i>}
                {!isNow && isThere && beside && <i className="after">{beside}</i>}
                {isNow && pointsRight(turn) && <Arrow turn={turn} />}
                {/* The doors are a picture below. */}
                <span className="sr-only">{isNow && after} {(isNow || !isThere) && moreOf(step)}</span>
              </button>
              {isNow && (after || beside) && <p aria-hidden>{[after, beside].filter(Boolean).join(". ")}</p>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Whether you turn around over your right side. */
const isOverRight = ({ route, line }: Screen, step: number) => sideOf(route?.steps[step], line, line?.stretches[step][0] ?? 0) === "right";

/** Why there's no way without stairs: right behind the exit's door, they begin. No light comes from there. */
const ONLY_STAIRS: HallwayView = { doors: [], ahead: "exit", others: { isAcross: false, isStraight: false }, length: 8, blockedAt: null, isHere: true, hasStairs: true };

/** The view down the hallway, with the doors you pass. */
function View({ screen: { says, picked, isBlocked, isChanging, isLost, directions }, plan }: { screen: Screen; plan: NonNullable<OpenMap["floor"]>["plan"] }) {
  const step = Math.min(picked ?? 0, (directions?.steps.length ?? 1) - 1);
  const view = aheadOf(plan, says, step, isBlocked);
  if (!view) return <div className="ahead">{says.noStairs && !isLost && plan.ways.a && <div className="view"><Hallway {...ONLY_STAIRS} isLeft isDark /></div>}</div>;
  return (
    <div className="ahead" aria-hidden>
      <div className="view"><Hallway key={`${directions!.letter} ${step}`} {...view} isLeft={isChanging} /></div>
      {view.doors.length > 0 && <Counts doors={view.doors} />}
      {plan.sign.doors.length === 0 && !view.isHere && <p className="no-doors">This map doesn’t show the doors.</p>}
    </div>
  );
}

/** A side without doors says nothing. */
const Counts = ({ doors }: { doors: PassedDoor[] }) => (
  <div className="counts">
    {(["left", "right"] as const).map((side) => {
      const many = doors.filter((door) => door.side === side).length;
      return many > 0 && <p key={side} data-side={side}><b>{many}</b> <span>{many === 1 ? "door" : "doors"} on <br />your {side}</span></p>;
    })}
  </div>
);

function Exits({ screen, plan }: { screen: Screen; plan: NonNullable<OpenMap["floor"]>["plan"] }) {
  // Without a way out, you still see which exits there are, and that they have stairs.
  const isOff = screen.exits.length === 0;
  const exits = isOff ? exitChoices(plan, { isBlocked: false, noStairs: false, isClosed: false }) : screen.exits;
  return (
    <Ways ways={exits.map((exit) => ({
      id: exit.id, words: exit.words, note: noteOf(exit), isOff, isOn: !isOff && exit.isTaken && !exit.isClosed,
      press: () => { if ((exit.letter === "B") !== screen.isBlocked) screen.set({ isBlocked: exit.letter === "B" }); },
    }))} />
  );
}

/** "Stairs", or the exit's own name with it. "Stair 2" says both. */
function noteOf({ isClosed, name, note, needsStairs }: ExitChoice) {
  if (isClosed) return "Closed";
  if (!name) return note;
  return needsStairs && /stair/i.test(name) ? name : `${name}, ${note.toLowerCase()}`;
}

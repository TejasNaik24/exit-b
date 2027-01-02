import { type FocusEvent, type PointerEvent, useEffect, useEffectEvent, useState } from "react";
import type { Walked } from "@/components/Floor";
import { directionsOf } from "@/lib/directions";
import { exitChoices } from "@/lib/floor/exits";
import { lightFrom } from "@/lib/floor/light";
import { signWords } from "@/lib/floor/names";
import { passedDoors } from "@/lib/floor/passed";
import { stepKey, walkTo } from "@/lib/motion/steps";
import type { Says, Wish } from "@/lib/motion/ways";
import type { OpenMap, Session } from "@/lib/reading/session";
import { blockWords } from "@/lib/words";

type Screen = Wish & { isFlat: boolean };
/** What someone picked stays lit. What they only point at is lit while they do. `heard`: for a screen reader, when the keyboard is somewhere else. */
type Steps = { picked: number | null; pointed: number | null; heard: number | null };

const THE_WHOLE_WAY: Steps = { picked: null, pointed: null, heard: null };

/** Everything the floor screen knows, and nothing about how it looks. Give it a new `key` for each map. */
export function useFloorScreen({ stage, floor }: Pick<OpenMap, "stage" | "floor">, { built, standAt }: Pick<Session, "built" | "standAt">) {
  const [screen, setScreen] = useState<Screen>({ isBlocked: false, noStairs: false, isFlat: false });
  const [steps, setSteps] = useState(THE_WHOLE_WAY);
  const [says, setSays] = useState<Says>({ isBlocked: false, noStairs: false, isClosed: false });
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isFinding, setIsFinding] = useState(false);
  const [isTurned, setIsTurned] = useState(false);

  /** Down in the hallway. `at` is where they are on the way, `to` the step they want to go to. */
  const [walking, setWalking] = useState<{ at: Walked | null; to: { step: number } | null } | null>(null);

  const plan = floor?.plan ?? null;
  const ways = says.noStairs ? plan?.stepFree : plan?.ways;
  const route = (says.isBlocked ? ways?.b : ways?.a) ?? null;
  const line = (says.isBlocked ? ways?.blocked : ways?.normal)?.way ?? null;
  const next = screen.noStairs ? plan?.stepFree : plan?.ways;
  const isLost = plan !== null && plan.floor.start === null;
  const isChanging = screen.noStairs !== says.noStairs || (screen.isBlocked && next?.a !== null) !== says.isBlocked;

  const point = (step: number | null) => setSteps((now) => (now.pointed === step ? now : { ...now, pointed: step }));
  const pick = (step: number | null) => setSteps((now) => ({ picked: step, pointed: now.pointed, heard: null }));
  const goTo = (step: number) => setWalking((now) => now && { ...now, to: { step } });
  const walk = useEffectEvent((event: KeyboardEvent) => {
    const by = line && route && !isChanging ? stepKey(event) : 0;
    if (by === 0) return;
    event.preventDefault();
    if (walking) return goTo(walkTo(walking.at?.step ?? null, by, route!.steps.length) ?? 0);
    // Someone who is on a step already goes along to the next one. Then that one gets read out anyway.
    const list = (event.target as Element).closest?.("[data-step]")?.closest("ol");
    const step = walkTo((list ? steps.pointed : null) ?? steps.picked, by, route!.steps.length);
    setSteps({ picked: step, pointed: null, heard: list ? null : step });
    list?.querySelector<HTMLElement>(`[data-step="${step ?? 0}"]`)?.focus();
  });
  useEffect(() => {
    if (stage !== "floor") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWalking(null);
      walk(event);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [stage]);

  const directions = plan && directionsOf(plan, says);
  const walked = walking?.at;
  return {
    isWalking: walking !== null,
    /** On the way back to where the other way begins. */
    isBack: walked?.isBack ?? false,
    /** The turn of that step is made, and now it goes straight on. */
    isAlong: walked?.isAlong ?? false,
    /** The step they're on while they walk. */
    walkedStep: walking ? (walked?.step ?? null) : null,
    /** Down into the hallway, and back up. */
    walk(isWalking: boolean) {
      setSteps(THE_WHOLE_WAY);
      setWalking(isWalking ? { at: null, to: null } : null);
    },
    /** Which of the three steps it is, from 0. null once the floor is there. */
    phase: stage === "reading" ? 0 : stage === "floor" ? null : isFinding ? 2 : 1,
    /** The map doesn't say where you are. Then the floor asks for it. */
    isLost,
    /** For someone who has said it, and clicked on the wrong place. Another place has another way, and nothing is in that one yet. */
    standElsewhere: isLost || floor?.sign.youAreHere !== null ? null : () => {
      setScreen((now) => ({ ...now, isBlocked: false }));
      setSteps(THE_WHOLE_WAY);
      standAt(null);
    },
    /** What the buttons say. The words follow a moment later. */
    ...screen,
    says,
    /** The way the words are about. null: the map shows none like that. */
    route,
    /** The same way on the floor. */
    line,
    /** The buttons say something new already, and the words are still about the old way. */
    isChanging,
    /** The same, ready to be shown: "This way to Exit A.", then each step in big and small words. */
    directions,
    /** On the button that blocks the way. null where there's nothing to block. */
    block: next?.a ? blockWords(screen.isBlocked, signWords({ kind: next.a.destination.kind, name: null }, "A")) : null,
    exits: plan ? exitChoices(plan, says) : [],
    /** The step that is lit. null: the whole way is. */
    step: steps.pointed ?? steps.picked,
    /** Only the one someone has picked. */
    picked: steps.picked,
    /** The one a screen reader should say, because the keyboard has just moved to it from somewhere else. */
    heardStep: steps.heard,
    pick,
    /** For the button of a step. All of them belong into one <ol>. */
    stepProps: (i: number) => ({
      "data-step": i,
      "aria-current": (walking ? walked?.step : steps.picked) === i ? ("step" as const) : undefined,
      onClick: () => (walking ? goTo(i) : pick(steps.picked === i ? null : i)),
      // Not onPointerEnter: if the list moves under a mouse that rests, nobody points at anything.
      onPointerMove: ({ pointerType }: PointerEvent) => { if (pointerType !== "touch") point(i); },
      onPointerLeave: () => point(null),
      onFocus: ({ target }: FocusEvent) => { if (target.matches(":focus-visible")) point(i); },
      onBlur: () => point(null),
    }),
    lightFrom: plan && lightFrom(plan.floor, route?.destination.id ?? null),
    /** The doors you pass on a step of `route`, in order. */
    doorsOn: (step: number) => (plan && route ? passedDoors(plan, route, line, step) : []),
    set(change: Partial<Screen>) {
      setScreen((now) => ({ ...now, ...change }));
      // Another way has other steps.
      if (change.isBlocked !== undefined || change.noStairs !== undefined) setSteps(THE_WHOLE_WAY);
    },
    isTurned,
    /** For the normal picture. 3D takes over from exactly this place, and then the picture can go. */
    holdPhoto,
    isPhotoShown: !isReady,
    /** For <Floor>. null while there's nothing to build yet. */
    floor: floor && stage !== "reading" && {
      plan: floor.plan, photo: floor.image, light: floor.light, photoAt,
      show: stage === "floor" ? ("floor" as const) : isReady ? ("build" as const) : ("photo" as const),
      isBlocked: screen.isBlocked, noStairs: screen.noStairs, isFlat: screen.isFlat,
      // While it changes, the words are still about the old way, and the floor already shows the new one.
      step: isChanging || walking ? null : (steps.pointed ?? steps.picked),
      onPoint: point,
      onPress: (step: number | null) => pick(step === steps.picked ? null : step),
      onStand: standAt,
      isWalking: walking !== null, walkTo: walking?.to,
      onWalk: (at: Walked) => setWalking((now) => now && { ...now, at }),
      canTurn: stage === "floor" && !screen.isFlat && !walking,
      onReady: () => setIsReady(true),
      onFinding: () => setIsFinding(true),
      onBuilt: built,
      onTurned: (isHome: boolean) => setIsTurned(!isHome),
      onSays(next: Says) {
        setSays(next);
        if (next.isBlocked !== says.isBlocked || next.noStairs !== says.noStairs) setSteps(THE_WHOLE_WAY);
      },
    },
  };
}

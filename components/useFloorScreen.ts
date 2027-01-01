import { useState } from "react";
import { exitChoices } from "@/lib/floor/exits";
import { lightFrom } from "@/lib/floor/light";
import { passedDoors } from "@/lib/floor/passed";
import type { Says, Wish } from "@/lib/motion/ways";
import type { OpenMap } from "@/lib/reading/session";

type Screen = Wish & { step: number | null; isFlat: boolean };

/** Everything the floor screen knows, and nothing about how it looks. Give it a new `key` for each map. */
export function useFloorScreen({ stage, floor }: Pick<OpenMap, "stage" | "floor">, onBuilt: () => void) {
  const [screen, setScreen] = useState<Screen>({ isBlocked: false, noStairs: false, step: null, isFlat: false });
  const [says, setSays] = useState<Says>({ isBlocked: false, noStairs: false, isClosed: false });
  const [photoAt, holdPhoto] = useState<Element | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isTurned, setIsTurned] = useState(false);

  const plan = floor?.plan ?? null;
  const ways = says.noStairs ? plan?.stepFree : plan?.ways;
  const route = (says.isBlocked ? ways?.b : ways?.a) ?? null;
  const line = (says.isBlocked ? ways?.blocked : ways?.normal)?.way ?? null;
  return {
    /** What the buttons say. The words follow a moment later. */
    ...screen,
    says,
    /** The way the words are about. null: the map shows none like that. */
    route,
    /** There's a way that something can block, or something blocks it already. */
    canBlock: route !== null || screen.isBlocked,
    exits: plan ? exitChoices(plan, says) : [],
    lightFrom: plan && lightFrom(plan.floor, route?.destination.id ?? null),
    /** The doors you pass on a step of `route`, in order. */
    doorsOn: (step: number) => (plan && route ? passedDoors(plan, route, line, step) : []),
    set: (change: Partial<Screen>) => setScreen((now) => ({ ...now, ...change })),
    isTurned,
    /** For the normal picture. 3D takes over from exactly this place, and then the picture can go. */
    holdPhoto,
    isPhotoShown: !isReady,
    /** For <Floor>. null while there's nothing to build yet. */
    floor: floor && stage !== "reading" && {
      plan: floor.plan, photo: floor.image, light: floor.light, photoAt,
      show: stage === "floor" ? ("floor" as const) : isReady ? ("build" as const) : ("photo" as const),
      isBlocked: screen.isBlocked, noStairs: screen.noStairs, isFlat: screen.isFlat, step: screen.step,
      canTurn: stage === "floor" && !screen.isFlat,
      onReady: () => setIsReady(true),
      onBuilt,
      onTurned: (isHome: boolean) => setIsTurned(!isHome),
      onSays(next: Says) {
        setSays(next);
        // Another way has other steps.
        if (next.isBlocked !== says.isBlocked || next.noStairs !== says.noStairs) setScreen((now) => ({ ...now, step: null }));
      },
    },
  };
}

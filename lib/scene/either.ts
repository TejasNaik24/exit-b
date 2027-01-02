import { createNight } from "./night/stage";
import { createStage as createDay, type Stage } from "./stage";

/** Until the landing page has the new look too, there are two scenes: one by day and one at night. What is played says which one. */
export function createStage(host: HTMLElement, chip: Parameters<typeof createNight>[1]): Stage {
  let size: Parameters<Stage["resize"]> | null = null;
  let now: { stage: Stage; isNight: boolean } | null = null;
  const pick = (isNight: boolean) => {
    if (now?.isNight === isNight) return now.stage;
    const old = now?.stage;
    now = { isNight, stage: isNight ? createNight(host, chip) : createDay(host, chip) };
    if (size) now.stage.resize(...size);
    old?.dispose();
    return now.stage;
  };
  return {
    load: (play) => pick(play.isNight ?? false).load(play),
    resize(...next) {
      size = next;
      now?.stage.resize(...next);
    },
    show: (shot) => now?.stage.show(shot) ?? null,
    cost: (shot) => now?.stage.cost(shot) ?? 0,
    clear: () => now?.stage.clear(),
    dispose: () => now?.stage.dispose(),
  };
}

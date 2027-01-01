"use client";

import { type ReactNode, type Ref, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { photoBox, project } from "@/lib/floor/camera";
import { atDoor, barrierBox, type Label, type Placed, placeLabels } from "@/lib/floor/labels";
import { numbersOn } from "@/lib/floor/rooms";
import { type FloorSign, signsOn } from "@/lib/floor/signs";
import type { Camera, PaperLight, Rect, Size, View, XY } from "@/lib/floor/types";
import { reachedAt } from "@/lib/floor/wave";
import { dipAt } from "@/lib/motion/dip";
import { createDirector, type Director, type Frame } from "@/lib/motion/director";
import { grip } from "@/lib/motion/grip";
import { createHand, type Hand, type HandStep } from "@/lib/motion/hand";
import type { Plan, Says, Wish } from "@/lib/motion/ways";
import { fitLook, type Look } from "@/lib/scene/look";
import { NOTICES } from "@/lib/words";
import { useTheater } from "./FloorTheater";

export type { Says, Wish };

/** For buttons that turn and zoom it, like the keys do. */
export type FloorHandle = { move(to: HandStep): void };

type Props = Partial<Wish> & {
  /** For another map, give the component another `key`. */
  plan: Plan;
  photo: ImageBitmap | HTMLImageElement;
  light: PaperLight | null;
  look: Look;
  /** photo: the picture lies flat, exactly where the normal one is. build: from there to the floor, in one shot. */
  show?: "photo" | "build" | "floor";
  /** For a page that moves the shot by scrolling, together with show="photo". Says how far it should be, in ms. Asked for every picture. */
  follow?: () => number;
  /** The normal picture on the page. Without it, the photo is as big as the floor's own space allows. */
  photoAt?: Element | null;
  /** Folds the floor back into the photo. */
  isFlat?: boolean;
  /** The step of the directions that is lit. */
  step?: number | null;
  view?: Partial<View>;
  /** Whether people can turn and zoom it with a mouse, fingers and keys. If it's never set, the view stays as it is. */
  canTurn?: boolean;
  ref?: Ref<FloorHandle>;
  /** Whether it's seen like in the beginning again, so there's nothing to reset. */
  onTurned?: (isHome: boolean) => void;
  /** What a sign on the floor looks like. */
  children: (sign: FloorSign) => ReactNode;
  /** One more sign, at what blocks the hallway. Its `kind` is "blocked". */
  hasBlockedSign?: boolean;
  /** The signs stay inside this element, and the building inside its padding. */
  className?: string;
  /** It's drawn for the first time. Now the normal picture can go. */
  onReady?: () => void;
  /** Whether it still looks exactly like the normal picture, or again. It starts like that. */
  onPhoto?: (isPhoto: boolean) => void;
  onBuilt?: () => void;
  /** What the words should be about. That changes a moment after the button, once you have seen why. First Exit A closes, then the words change. */
  onSays?: (says: Says) => void;
  /** The camera of every picture, for a design that draws something around the floor. `project` says where a place is on the screen. */
  onCamera?: (camera: Camera, screen: Size) => void;
};

const HOME: View = { turn: 0, tilt: 0.58, zoom: 1, focus: { x: 50, y: 30 } };
// Pixels that no sign may cover, around where you stand and where a line ends.
const DOT = 26;
const TIP = 16;

/** The floor in 3D, as big as its space, with its signs. */
export function Floor({
  plan, photo, light, look, show = "floor", follow, photoAt, isBlocked = false, noStairs = false, isFlat = false, step = null, view, canTurn, ref,
  children, hasBlockedSign, className, onReady, onPhoto, onBuilt, onSays, onTurned, onCamera,
}: Props) {
  const theater = useTheater();
  const space = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const sizes = useRef(new Map<string, Size>());
  const stage = useRef<{ director: Director; wake(): void } | null>(null);
  const hand = useRef<Hand | null>(null);
  const [says, setSays] = useState<Says>({ isBlocked, noStairs, isClosed: isBlocked });

  const ways = noStairs ? plan.stepFree : plan.ways;
  const rest = isBlocked ? ways.blocked : ways.normal;
  const fitted = useMemo(() => fitLook(look, plan.floor.halfWidth), [look, plan]);
  /** They lie in the part of each room that the wall in front doesn't hide. */
  const hidden = fitted.wallHeight * Math.tan(view?.tilt ?? HOME.tilt);
  const hasNumbers = look.numbers !== undefined;
  const numbers = useMemo(() => (hasNumbers ? numbersOn(plan, hidden) : []), [plan, hasNumbers, hidden]);
  const signs = useMemo(() => {
    const all = signsOn(plan, says.noStairs ? plan.stepFree : plan.ways, says.isClosed, hasBlockedSign);
    return numbers.length > 0 ? all.filter(({ kind }) => kind !== "room") : all;
  }, [plan, says, hasBlockedSign, numbers]);
  /** When the wave gets to each sign. Before that, it isn't up yet. */
  const upAt = useMemo(() => {
    const at = ({ id, kind, at: place }: FloorSign) => (kind === "you" || kind === "blocked" ? 0 : plan.wave && (plan.wave.exits[id] ?? reachedAt(plan.wave, place)));
    return new Map(signs.map((sign) => [sign.id, at(sign) ?? Infinity]));
  }, [plan, signs]);

  const start = useEffectEvent(() =>
    createDirector(
      { wave: plan.wave, ...ways.normal },
      { still: matchMedia("(prefers-reduced-motion: reduce)").matches, at: show === "floor" ? rest : undefined },
    ));

  const aim = useEffectEvent(() => {
    const { free } = spacesOf(space.current!);
    const home: View = { ...HOME, focus: plan.floor.start ?? HOME.focus, ...view, zoom: 1 };
    return { free, photo: photoAt ? rectOf(photoAt) : photoBox(plan.size, free), home, view: { ...home, zoom: view?.zoom ?? 1 } };
  });

  /**
   * Puts every sign next to its place. They stand once the walls do, and the wave has come by. While it turns, only the most important ones.
   * Everything that could come later already has its room, both lines and the barrier. So nothing jumps when the way is blocked.
   */
  const putUp = useEffectEvent((camera: Camera | null, screen: Size, { moment, isBuilt }: Frame, before: Placed[], isTurning: boolean): Placed[] => {
    if (!camera) {
      for (const element of layer.current!.children) element.removeAttribute("data-up");
      return before;
    }
    const { start: you, doors } = plan.floor;
    const on = ({ x, y }: XY, height = 0) => project(camera, [x, height, y], screen);
    const isMust = ({ kind, letter }: FloorSign) => kind === "you" || letter !== null;
    const isThere = ({ id }: FloorSign) => sizes.current.has(id) && (isBuilt || moment.wave >= upAt.get(id)!);
    const isBarred = moment.blockages.some(({ amount }) => amount > 0.5);
    const standing = moment.walls < 1 ? [] : signs.filter((sign) => isThere(sign) && (isMust(sign) || sign.kind === "blocked" || !isTurning));
    const labels = standing.map((sign) => ({ ...sign, must: isMust(sign) })).map(({ id, kind, must, at, door }): Label => ({
      id,
      size: sizes.current.get(id)!,
      must,
      ...(door === null ? { at: on(at, kind === "you" ? 0 : fitted.wallHeight) } : atDoor(doors[door], fitted.wallHeight, camera, screen)),
    }));
    const clear = (pixel: XY | null, size: number): Rect[] => (pixel ? [{ x: pixel.x - size / 2, y: pixel.y - size / 2, width: size, height: size }] : []);
    const lines = [ways.normal, ways.blocked].flatMap(({ way }) => (way ? [way.points] : []));
    const written = numbers.map(({ at, width }) => [{ x: at.x - width / 2, y: at.y }, { x: at.x + width / 2, y: at.y }]);
    const barrier = ways.blocked.blockage && barrierBox(ways.blocked.blockage, plan.floor.halfWidth, fitted.wallHeight, camera, screen);
    const placed = placeLabels(labels, {
      free: spacesOf(space.current!).all,
      keepClear: [...clear(you && on(you), DOT), ...lines.flatMap((points) => clear(on(points[points.length - 1]), TIP)), ...(barrier ? [barrier] : [])],
      lines: [...lines, ...written].map((points) => points.flatMap((point) => on(point) ?? [])),
      before,
    });
    for (const element of layer.current!.children as HTMLCollectionOf<HTMLElement>) {
      const i = labels.findIndex(({ id }) => id === element.dataset.sign);
      const isUp = i >= 0 && placed[i].spot !== null && (labels[i].id !== "blocked" || isBarred);
      element.toggleAttribute("data-up", isUp);
      if (!isUp) continue;
      const [x, y] = [Math.round(placed[i].x), Math.round(placed[i].y)];
      element.style.transform = `translate(${x}px, ${y}px)`;
      // From the sign's corner to the place it's about, for a design that draws a pole.
      element.style.setProperty("--to-x", `${labels[i].at!.x - x}px`);
      element.style.setProperty("--to-y", `${labels[i].at!.y - y}px`);
    }
    return placed;
  });

  const listen = useEffectEvent(({ moment, says: about }: Frame) => {
    const found = [plan.ways, plan.stepFree].find(({ normal, blocked }) => about === normal || about === blocked);
    const wish: Wish = found ? { isBlocked: about === found.blocked, noStairs: found === plan.stepFree } : says;
    const exit = (wish.noStairs ? plan.stepFree : plan.ways).a?.destination.id;
    const isClosed = exit !== undefined && (moment.closed[exit] ?? 0) > 0.5;
    if (wish.isBlocked === says.isBlocked && wish.noStairs === says.noStairs && isClosed === says.isClosed) return;
    const next = { isBlocked: wish.isBlocked, noStairs: wish.noStairs, isClosed };
    onSays?.(next);
    setSays(next);
  });

  const seek = useEffectEvent((director: Director) => follow && director.seek(follow()));
  const tell = useEffectEvent((news: "ready" | "built") => (news === "ready" ? onReady : onBuilt)?.());
  const tellPhoto = useEffectEvent((isPhoto: boolean) => onPhoto?.(isPhoto));
  const tellTurned = useEffectEvent((isHome: boolean) => onTurned?.(isHome));
  const tellCamera = useEffectEvent((camera: Camera, screen: Size) => onCamera?.(camera, screen));

  useEffect(() => {
    const director = start();
    const { fontWeight: weight, fontFamily: family } = getComputedStyle(space.current!);
    let frame = director.next(0);
    let before: Placed[] = [];
    let seen: { camera: Camera; screen: Size } | null = null;
    let [isTurning, isSettled] = [false, true];
    const told = { ready: false, photo: true, built: false, home: true };
    const { wake, leave } = theater.perform({
      play: { floor: plan.floor, photo, size: plan.size, light, wave: plan.wave, look: fitted, numbers, font: { weight, family } },
      direct(_, passed) {
        seek(director);
        frame = director.next(passed);
        const dim = fitted.dip * dipAt(frame.moment);
        const aimed = aim();
        const held = seen && hand.current?.next(passed, { ...seen, free: aimed.free });
        const wasTurning = isTurning;
        isTurning = held ? !held.isCalm : false;
        isSettled = (wasTurning && !isTurning) || (frame.isStill && !held?.isMoving);
        return { moment: frame.moment, step: frame.step ?? undefined, flow: frame.flow, dim, ...aimed, view: held?.view ?? aimed.view, again: frame.isMoving || Boolean(held?.isMoving) };
      },
      drawn(camera, _, screen) {
        seen = camera && { camera, screen };
        // While something moves, the signs keep their spots. After that, each one goes to the best there is.
        before = putUp(camera, screen, frame, isSettled ? [] : before, isTurning);
        listen(frame);
        if (camera) tellCamera(camera, screen);
        const isHome = hand.current?.isHome() ?? true;
        if (isHome !== told.home) tellTurned(isHome);
        told.home = isHome;
        if (!told.ready && camera) tell("ready");
        if (camera && frame.isPhoto !== told.photo) tellPhoto((told.photo = frame.isPhoto));
        if (!told.built && frame.isBuilt) tell("built");
        told.ready ||= camera !== null;
        told.built = frame.isBuilt;
      },
    });
    stage.current = { director, wake };
    return () => {
      stage.current = null;
      leave();
    };
  }, [theater, plan, photo, light, fitted, numbers]);

  useEffect(() => {
    const { director, wake } = stage.current!;
    if (show === "build") director.build();
    if (show === "floor") director.skip();
    director.go(rest);
    director.fold(isFlat);
    director.light((step !== null && rest.way?.stretches[step]) || null);
    wake();
  }, [theater, plan, photo, light, fitted, numbers, show, rest, isFlat, step, view]);

  // The page can move the floor's space while it scrolls, and the shot with it.
  useEffect(() => {
    const wake = () => stage.current?.wake();
    addEventListener("scroll", wake, { passive: true });
    return () => removeEventListener("scroll", wake);
  }, []);

  const isTurnable = canTurn !== undefined;
  const takeHand = useEffectEvent(() => {
    const { width, depth } = plan.floor.straight;
    return createHand({ home: aim().home, floor: { width, depth }, still: matchMedia("(prefers-reduced-motion: reduce)").matches });
  });
  useEffect(() => {
    if (!isTurnable) return;
    hand.current = takeHand();
    return () => {
      hand.current = null;
    };
  }, [plan, view, isTurnable]);
  useEffect(() => {
    if (canTurn) return grip(space.current!, hand.current!, () => stage.current?.wake());
  }, [plan, view, canTurn]);
  useImperativeHandle(ref, () => ({
    move(to) {
      hand.current?.step(to);
      stage.current?.wake();
    },
  }), []);

  // A sign is as big as its words and its font, and both can change.
  useLayoutEffect(() => {
    const known = sizes.current;
    const watcher = new ResizeObserver((entries) => {
      for (const { target, borderBoxSize: [box] } of entries) {
        const { sign } = (target as HTMLElement).dataset;
        if (sign) known.set(sign, { width: box.inlineSize, height: box.blockSize });
      }
      stage.current?.wake();
    });
    for (const element of [space.current!, ...layer.current!.children]) watcher.observe(element);
    return () => watcher.disconnect();
  }, [signs]);

  return (
    <div ref={space} className={className} {...(canTurn && { tabIndex: 0, role: "group", "aria-label": NOTICES.keys })}>
      <div ref={layer} aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        {signs.map((sign) => (
          <div key={sign.id} data-sign={sign.id} data-kind={sign.kind} className="absolute left-0 top-0 w-max not-data-up:invisible">
            {children(sign)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A plain object, because the browser's own rectangle loses its numbers when it's copied. */
function rectOf(element: Element): Rect {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

/** The whole element, and what's inside its padding. */
function spacesOf(element: HTMLElement): { all: Rect; free: Rect } {
  const all = rectOf(element);
  const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(element);
  const [top, right, bottom, left] = [paddingTop, paddingRight, paddingBottom, paddingLeft].map(parseFloat);
  return { all, free: { x: all.x + left, y: all.y + top, width: all.width - left - right, height: all.height - top - bottom } };
}

"use client";

import { type ReactNode, type Ref, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { behindTop, edgesOf, fitCamera, floorAt, photoBox, project } from "@/lib/floor/camera";
import { distance, isInside } from "@/lib/floor/geometry";
import { atDoor, barrierBox, type Label, type Placed, placeLabels } from "@/lib/floor/labels";
import { firstMark, moveMark } from "@/lib/floor/mark";
import { edgeOf, numbersOn } from "@/lib/floor/rooms";
import { type FloorSign, isMust, signsOn, youAt } from "@/lib/floor/signs";
import { stepsOf } from "@/lib/floor/stairs";
import { stepAt, stretchOf } from "@/lib/floor/steps";
import type { Camera, FloorExit, PaperLight, Rect, Size, View, XY } from "@/lib/floor/types";
import { reachedAt } from "@/lib/floor/wave";
import { dipAt } from "@/lib/motion/dip";
import { createDirector, type Director, type Frame } from "@/lib/motion/director";
import { grip } from "@/lib/motion/grip";
import { createHand, type Hand, type HandStep } from "@/lib/motion/hand";
import { watchPointer } from "@/lib/motion/pointer";
import { markKey } from "@/lib/motion/steps";
import { type Plan, type Says, type Wish, wishOf } from "@/lib/motion/ways";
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
  /** Something lies over all of it, so there's no need to draw it. */
  isCovered?: boolean;
  /** The step of the directions that is lit. */
  step?: number | null;
  /** The step whose part of the way the mouse is over. */
  onPoint?: (step: number | null) => void;
  /** Someone clicked or tapped the way, or beside it. Then it's null. */
  onPress?: (step: number | null) => void;
  /** For a map that doesn't say where you are. The sign "You" follows the mouse or the arrow keys, until a click, a tap or Enter says: here. */
  onStand?: (place: XY) => void;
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
  /** The signs of the two ways out are doorways. They stand right behind the exit's own door, and nothing moves them. */
  hasDoorways?: boolean;
  /** The signs stay inside this element, and the building inside its padding. */
  className?: string;
  /** It's drawn for the first time. Now the normal picture can go. */
  onReady?: () => void;
  /** Whether it looks exactly like the normal picture. Said for the first picture, and for every change. */
  onPhoto?: (isPhoto: boolean) => void;
  /** The floor stands, and now the wave looks for the ways out. */
  onFinding?: () => void;
  onBuilt?: () => void;
  /** What the words should be about. That changes a moment after the button, once you have seen why. First Exit A closes, then the words change. Said for the first picture too. */
  onSays?: (says: Says) => void;
  /** The camera of every picture, for a design that draws something around the floor. `project` says where a place is on the screen. */
  onCamera?: (camera: Camera, screen: Size) => void;
};

const USUAL: Size = { width: 1100, height: 700 };
const HOME: View = { turn: 0, tilt: 0.58, zoom: 1, focus: { x: 50, y: 30 } };
// Pixels that no sign may cover, around where you stand and where a line ends.
const DOT = 26;
const TIP = 16;
const AIR = 4; // Between the line and a sign.

/** The floor in 3D, as big as its space, with its signs. */
export function Floor({
  plan, photo, light, look, show = "floor", follow, photoAt, isBlocked = false, noStairs = false, isFlat = false, isCovered = false, step = null, view, canTurn, ref,
  children, hasBlockedSign, hasDoorways = false, className, onReady, onPhoto, onFinding, onBuilt, onSays, onTurned, onCamera, onPoint, onPress, onStand,
}: Props) {
  const theater = useTheater();
  const space = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const sizes = useRef(new Map<string, Size>());
  const stage = useRef<{ director: Director; wake(): void; cover(isCovered: boolean): void; leave(): void } | null>(null);
  const hand = useRef<Hand | null>(null);
  /** The hand that turned this floor last. Someone who comes back finds it like that, and after a change it goes home from there. */
  const lastHand = useRef<{ plan: Plan; view?: Partial<View>; hand: Hand } | null>(null);
  const toldHome = useRef(true);
  /** How it was seen in the last picture. That one stays until the next is there, so this does too. */
  const sight = useRef<{ camera: Camera; screen: Size } | null>(null);
  /** Where someone might be, while they haven't said it yet. */
  const mark = useRef<XY | null>(null);
  const hasStood = useRef(false);
  const hasJustStood = useRef(false);
  const [says, setSays] = useState<Says>({ isBlocked, noStairs, isClosed: isBlocked });

  // In the photo everything is somewhere else, so there nobody can point at anything.
  const isTouchable = show === "floor" && !isFlat;
  const isAsking = onStand !== undefined && isTouchable && plan.floor.start === null;

  const ways = noStairs ? plan.stepFree : plan.ways;
  const rest = isBlocked ? ways.blocked : ways.normal;
  const fitted = useMemo(() => fitLook(look, plan.floor.halfWidth, plan.floor.hasRooms), [look, plan]);
  const hasNumbers = look.numbers !== undefined;
  const { turn, tilt } = { ...HOME, ...view };
  /** They lie where no wall hides them, in a usual window. They can't move with its size, or the floor would have to be built again. */
  const numbers = useMemo(() => {
    if (!hasNumbers) return [];
    const camera = fitCamera(edgesOf(plan.floor, fitted.wallHeight), { ...HOME, turn, tilt }, USUAL, { x: 0, y: 0, ...USUAL });
    return numbersOn(plan, (wall) => behindTop(camera, fitted.wallHeight, wall));
  }, [plan, hasNumbers, fitted, turn, tilt]);
  /** What signs leave free if they can, apart from the line: numbers, doors and the steps of stairs. */
  const thin = useMemo(() => [
    ...numbers.map(edgeOf),
    ...(numbers.length === 0 ? [] : plan.floor.doors.map(({ at, angle, width }) => [-0.5, 0.5].map((share) => ({ x: at.x + Math.cos(angle) * width * share, y: at.y + Math.sin(angle) * width * share })))),
    ...(fitted.stairs ? plan.floor.exits.flatMap((exit) => stepsOf(exit, plan.floor)).map(({ a, b }) => [a, b]) : []),
  ], [plan, numbers, fitted]);
  const signs = useMemo(() => {
    const all = signsOn(plan, says.noStairs ? plan.stepFree : plan.ways, says.isClosed, hasBlockedSign);
    return [...(isAsking ? [youAt({ x: 0, y: 0 })] : []), ...(numbers.length > 0 ? all.filter(({ kind }) => kind !== "room") : all)];
  }, [plan, says, hasBlockedSign, numbers, isAsking]);
  /** Without any way out that works, both exits still have their doorways, and those are shut. */
  const isDoorway = ({ id, letter }: Pick<FloorSign, "id" | "letter">) =>
    hasDoorways && (letter !== null || (says.noStairs && !plan.stepFree.a && [plan.ways.a, plan.ways.b].some((way) => way?.destination.id === id)));
  /** When the wave gets to each sign. Before that, it isn't up yet. */
  const upAt = useMemo(() => {
    const at = ({ id, kind, at: place }: FloorSign) => (kind === "you" || kind === "blocked" ? 0 : plan.wave && (plan.wave.exits[id] ?? reachedAt(plan.wave, place)));
    return new Map(signs.map((sign) => [sign.id, at(sign) ?? Infinity]));
  }, [plan, signs]);

  const start = useEffectEvent(() => {
    const at = hasStood.current ? { ...rest, way: null, exit: null } : rest; // Someone has just said where they are, so the way draws itself from there.
    return createDirector(
      { wave: plan.wave, ...(follow ? plan.ways : ways).normal }, // A page that scrolls always tells the same story.
      { still: matchMedia("(prefers-reduced-motion: reduce)").matches, at: show === "floor" ? at : undefined },
    );
  });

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
    const { start, doors } = plan.floor;
    const you = start ?? mark.current;
    const on = ({ x, y }: XY, height = 0) => project(camera, [x, height, y], screen);
    const isThere = ({ id }: FloorSign) => sizes.current.has(id) && (isBuilt || moment.wave >= upAt.get(id)!);
    const isBarred = moment.blockages.some(({ amount }) => amount > 0.5);
    const standing = moment.walls < 1 ? [] : signs.filter((sign) => isThere(sign) && (isMust(sign) || !isTurning));
    const labels = standing.map((sign) => ({ ...sign, must: isMust(sign) })).map(({ id, kind, letter, must, at, door }): Label => ({
      id,
      size: sizes.current.get(id)!,
      must,
      isFixed: isDoorway({ id, letter }),
      ...(kind === "you" ? { at: you && on(you) } : door === null ? { at: isDoorway({ id, letter }) ? on(doorwayOf(plan.floor.exits.find((exit) => exit.id === id)!)) : on(at, fitted.wallHeight) } : atDoor(doors[door], fitted.wallHeight, camera, screen)),
    }));
    const clear = (pixel: XY | null, size: number): Rect[] => (pixel ? [{ x: pixel.x - size / 2, y: pixel.y - size / 2, width: size, height: size }] : []);
    const lines = [ways.normal, ways.blocked].flatMap(({ way }) => (way ? [way.points] : []));
    const barrier = ways.blocked.blockage && barrierBox(ways.blocked.blockage, plan.floor.halfWidth, fitted.wallHeight, camera, screen);
    /** Half of the line as it's drawn, in pixels. */
    const half = ([{ x, y }]: XY[]) => {
      const [here, there] = [on({ x, y }), on({ x: x + 1, y })];
      return (Math.max(4, here && there ? fitted.lineWidth * distance(here, there) : 0) / 2) + AIR;
    };
    const placed = placeLabels(labels, {
      free: spacesOf(space.current!).all,
      keepClear: [...clear(you && on(you), DOT), ...lines.flatMap((points) => clear(on(points[points.length - 1]), TIP)), ...(barrier ? [barrier] : [])],
      lines: [...lines.map((points) => ({ points, half: half(points) })), ...thin.map((points) => ({ points, half: 0 }))].map((line) => ({ ...line, points: line.points.flatMap((point) => on(point) ?? []) })),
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

  const listen = useEffectEvent(({ moment, says: about }: Frame, isFirst: boolean) => {
    const wish = wishOf(plan, about) ?? says;
    const exit = (wish.noStairs ? plan.stepFree : plan.ways).a?.destination.id;
    const isClosed = exit !== undefined && (moment.closed[exit] ?? 0) > 0.5;
    if (!isFirst && wish.isBlocked === says.isBlocked && wish.noStairs === says.noStairs && isClosed === says.isClosed) return;
    const next = { isBlocked: wish.isBlocked, noStairs: wish.noStairs, isClosed };
    onSays?.(next);
    setSays(next);
  });

  const seek = useEffectEvent((director: Director) => follow && director.seek(follow()));
  const tell = useEffectEvent((news: "ready" | "finding" | "built") => ({ ready: onReady, finding: onFinding, built: onBuilt })[news]?.());
  const tellPhoto = useEffectEvent((isPhoto: boolean) => onPhoto?.(isPhoto));
  const tellTurned = useEffectEvent((isHome: boolean) => onTurned?.(isHome));
  const tellCamera = useEffectEvent((camera: Camera, screen: Size) => onCamera?.(camera, screen));

  useEffect(() => {
    const director = start();
    const { fontWeight: weight, fontFamily: family } = getComputedStyle(space.current!);
    let frame = director.next(0);
    let before: Placed[] = [];
    let [isTurning, isSettled] = [false, true];
    const told: { ready: boolean; photo: boolean | null; finding: boolean; built: boolean } = { ready: false, photo: null, finding: false, built: false };
    const { wake, cover, leave } = theater.perform({
      play: { floor: plan.floor, photo, size: plan.size, light, wave: plan.wave, look: fitted, numbers, font: { weight, family } },
      direct(_, passed) {
        seek(director);
        frame = director.next(passed);
        const dim = fitted.dip * dipAt(frame.moment);
        const aimed = aim();
        const held = sight.current && hand.current?.next(passed, { ...sight.current, free: aimed.free });
        const wasTurning = isTurning;
        isTurning = held ? !held.isCalm : false;
        isSettled = (wasTurning && !isTurning) || (frame.isStill && !held?.isMoving);
        return { moment: frame.moment, step: frame.step ?? undefined, flow: frame.flow, dim, mark: mark.current, ...aimed, view: held?.view ?? hand.current?.view() ?? aimed.view, again: frame.isMoving || Boolean(held?.isMoving) };
      },
      drawn(camera, _, screen) {
        sight.current = camera && { camera, screen };
        // While something moves, the signs keep their spots. After that, each one goes to the best there is.
        before = putUp(camera, screen, frame, isSettled ? [] : before, isTurning);
        if (camera) {
          listen(frame, !told.ready);
          tellCamera(camera, screen);
        }
        const isHome = hand.current?.isHome() ?? true;
        if (isHome !== toldHome.current) tellTurned(isHome);
        toldHome.current = isHome;
        if (!told.ready && camera) tell("ready");
        if (camera && frame.isPhoto !== told.photo) tellPhoto((told.photo = frame.isPhoto));
        if (!told.finding && frame.isFinding) tell("finding");
        if (!told.built && frame.isBuilt) tell("built");
        told.ready ||= camera !== null;
        told.finding = frame.isFinding;
        told.built = frame.isBuilt;
      },
    });
    stage.current = { director, wake, cover, leave };
    return () => {
      stage.current = null;
      leave();
    };
  }, [theater, plan, photo, light, fitted, numbers]);

  // React takes the elements off the page a moment before the effect above ends. Until then, no picture may be drawn that looks for them.
  useLayoutEffect(() => () => stage.current?.leave(), []);

  useEffect(() => {
    const { director, wake } = stage.current!;
    if (show === "build") director.build();
    if (show === "floor") director.skip();
    director.go(rest);
    director.fold(isFlat);
    director.light(rest.way && step !== null && step < rest.way.stretches.length ? stretchOf(rest.way, step) : null);
    wake();
  }, [theater, plan, photo, light, fitted, numbers, show, rest, isFlat, step, view]);

  useEffect(() => stage.current!.cover(isCovered), [theater, plan, photo, light, fitted, numbers, isCovered]);

  // The page can move the floor's space while it scrolls, and the shot with it.
  useEffect(() => {
    const wake = () => stage.current?.wake();
    addEventListener("scroll", wake, { passive: true });
    return () => removeEventListener("scroll", wake);
  }, []);

  const isTurnable = canTurn !== undefined;
  const takeHand = useEffectEvent(() => {
    const last = lastHand.current;
    if (last?.plan === plan && last.view === view) return last.hand;
    const { width, depth } = plan.floor.straight;
    const made = createHand({ home: aim().home, from: last?.hand.view(), floor: { width, depth }, still: matchMedia("(prefers-reduced-motion: reduce)").matches });
    lastHand.current = { plan, view, hand: made };
    return made;
  });
  useEffect(() => {
    if (!isTurnable) return;
    hand.current = takeHand();
    return () => {
      hand.current?.cancel();
      hand.current = null;
    };
  }, [plan, view, isTurnable]);
  useEffect(() => {
    if (canTurn) return grip(space.current!, hand.current!, () => stage.current?.wake());
  }, [plan, view, canTurn]);

  const stepUnder = useEffectEvent((pixel: XY | null) => {
    return pixel && sight.current && rest.way && stepAt(pixel, rest.way, sight.current.camera, sight.current.screen, fitted.lineWidth / 2);
  });
  /** null outside of the building. */
  const placeUnder = useEffectEvent((pixel: XY | null) => {
    const place = pixel && sight.current && floorAt(sight.current.camera, pixel, sight.current.screen);
    return place && isInside(plan.floor.outline, place) ? place : null;
  });
  const moveTo = (place: XY | null) => {
    mark.current = place;
    stage.current?.wake();
  };
  const stand = useEffectEvent((place: XY | null) => {
    if (!place) return;
    hasStood.current = hasJustStood.current = true;
    onStand?.(place);
  });
  const point = useEffectEvent((pixel: XY | null) => (isAsking ? moveTo(placeUnder(pixel)) : onPoint?.(stepUnder(pixel))));
  const press = useEffectEvent((pixel: XY, isSecond: boolean) => {
    // A double-click says "here" with its first half. The second half isn't about the way that starts there.
    if (isSecond && hasJustStood.current) return;
    hasJustStood.current = false;
    if (isAsking) stand(placeUnder(pixel));
    else onPress?.(stepUnder(pixel));
  });
  const hears = isTouchable && (isAsking || onPoint !== undefined || onPress !== undefined);
  useEffect(() => {
    if (hears) return watchPointer(space.current!, { over: (pixel) => point(pixel), press: (pixel, isSecond) => press(pixel, isSecond) });
  }, [hears]);
  const type = useEffectEvent((event: KeyboardEvent) => {
    const key = markKey(event);
    if (!key || !sight.current || (key === "Enter" && !mark.current)) return;
    event.preventDefault();
    if (key === "Enter") return stand(mark.current);
    moveTo(mark.current ? moveMark(mark.current, key, sight.current.camera, sight.current.screen, plan.floor.outline) : firstMark(plan.floor));
  });
  useEffect(() => {
    if (!isAsking) return;
    const onKey = (event: KeyboardEvent) => type(event);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      mark.current = null;
    };
  }, [isAsking]);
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
    <div ref={space} className={className} data-asking={isAsking || undefined} {...(canTurn && { tabIndex: 0, role: "group", "aria-label": NOTICES.keys })}>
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

const BEHIND = 2.6; // Floor units. So a doorway covers neither the hallway nor much of the next room.

/** Where the doorway of an exit stands: just behind its door, on the way to where the way ends. */
function doorwayOf({ at, place, angle }: FloorExit): XY {
  const far = Math.min(BEHIND, distance(at, place));
  return { x: at.x + Math.cos(angle) * far, y: at.y + Math.sin(angle) * far };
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

import { distance } from "../floor/geometry";
import { alongLine } from "../floor/line";
import type { Blockage, Line, XY } from "../floor/types";
import type { Rest } from "./flip";
import type { Stand } from "./flight";

// Walking along the way out, in the hallway. It walks by itself until someone wants to do it: with the arrow keys, by dragging,
// or with a step of the directions. All distances are in floor units, and all times in ms.

/** Where someone stands: this far along this line. */
export type Here = { line: Line; at: number };

/** A piece of a line. They walk it backwards if `to` is smaller than `from`. */
type Leg = { line: Line; from: number; to: number };

export type WalkFrame = {
  stand: Stand;
  /** 0: up above the building. 1: in the hallway. */
  share: number;
  /** The step of the way they're on. null on the way back to it. */
  step: number | null;
  isBack: boolean;
  /** They have made the turn of this step already, and now it goes straight on. */
  isAlong: boolean;
  isMoving: boolean;
};

export type Walk = {
  /** Comes down to the beginning of this way. */
  start(rest: Rest): void;
  leave(): void;
  /** There's another way now. They stop, and after this long they turn around. */
  turn(rest: Rest, wait: number): void;
  /** So much further, or back. */
  push(by: number): void;
  /** A key that is held down: 1, -1, or 0 once it's let go. */
  hold(way: number): void;
  goTo(step: number): void;
  /** Where they are, or where they come to a stop if they're walking. */
  here(): Here | null;
  isIn(): boolean;
  next(passed: number): WalkFrame;
};

const DOWN_MS = 2800;
const UP_MS = 2000;
const DOWN = 0.92; // Of the flight. By then they can start to walk.
const PACE = 7.5; // Units per second. About four meters, so a hallway takes a few seconds and not a minute.
const KEY_PACE = 12;
const MOST_PACE = 24;
const TAU_MS = 240; // How fast a walk starts and stops.
const SPRING = { usual: 6, around: 3.1 }; // How fast the head turns, per second.
const PITCH = -0.05;
const CLOSE = 0.02;
// All in half hallways.
const AHEAD = 3.1; // They look this far ahead. So they start to turn a little before the corner.
const STOP = 4; // Before the exit's door.
const CORNER = 3.5; // Before a corner that has the exit right behind it.
const GLANCE = 0.55; // How far they turn to that exit, compared to right at it.
const SOON = 4.7; // Before a corner. Then the next step is the turn.
const TURNED = 1.6; // After a corner.
const BARRIER = { near: 5, best: 7.5, far: 12, least: 2.5, beside: 1.5 };

/** The same way out, for someone who stands here. What blocks the way is ahead of them, and the new strip starts at their feet. */
export function fromHere(rest: Rest, { line, at }: Here, half: number): Rest {
  const { way } = rest;
  const shared = way && (way === line ? at : Math.min(at, sharedOf(line, way)));
  const blockage = rest.blockage && blockAhead(rest.blockage, line, at, way && way !== line ? sharedOf(line, way) : 0, half);
  if (shared === null) return { ...rest, blockage };
  const isBack = at - shared > CLOSE;
  return { ...rest, blockage, lead: isBack ? { line, from: at, to: shared } : undefined, join: shared };
}

function blockAhead(blockage: Blockage, line: Line, at: number, shared: number, half: number): Blockage {
  const away = blockage.along - at;
  const isSeen = (along: number) => bendsOf(line).every((bend) => bend <= at || bend >= along);
  if (away > BARRIER.near * half && away < BARRIER.far * half && isSeen(blockage.along)) return blockage;
  const least = Math.max(at + BARRIER.least * half, shared + BARRIER.beside * half);
  const bend = bendsOf(line).find((one) => one > least + half) ?? Infinity;
  const along = Math.min(line.door, Math.max(least, Math.min(at + BARRIER.best * half, bend - half)));
  return { ...blockage, ...alongLine(line, along), along, wide: 2 * half };
}

const bendsOf = ({ points, walked }: Line) => {
  const angles = points.slice(1).map((p, i) => Math.atan2(p.y - points[i].y, p.x - points[i].x));
  return walked.filter((_, i) => i > 0 && i < angles.length && distance(points[i - 1], points[i]) > 0 && distance(points[i], points[i + 1]) > 0 && Math.abs(Math.sin(angles[i] - angles[i - 1])) > 0.05);
};

/** How far two ways are the same. */
function sharedOf(p: Line, q: Line): number {
  let along = 0;
  const end = Math.min(p.length, q.length);
  while (along < end && distance(alongLine(p, along + 0.25).at, alongLine(q, along + 0.25).at) < 0.35) along += 0.25;
  return Math.min(end, along);
}

export function createWalk({ half, eye, still }: { half: number; eye: number; still: boolean }): Walk {
  let legs: Leg[] = [];
  let way: Line | null = null;
  let isAround = false; // Whether its exit is right behind a corner.
  let [far, speed, held] = [0, 0, 0];
  let goal: number | null = null;
  let isAuto = false;
  let flight = 0;
  let isIn = false;
  const head = { at: 0, speed: 0, pace: SPRING.usual };
  let waiting: { rest: Rest; left: number } | null = null;
  let spot: Here | null = null;

  const long = ({ from, to }: Leg) => Math.abs(to - from);
  const total = () => legs.reduce((sum, leg) => sum + long(leg), 0);
  const legAt = (along: number) => {
    let left = Math.max(0, along);
    for (const [i, leg] of legs.entries()) {
      if (left <= long(leg) || i === legs.length - 1) return { leg, at: leg.from + Math.sign(leg.to - leg.from) * Math.min(left, long(leg)) };
      left -= long(leg);
    }
    return null;
  };
  const placeAt = (along: number): XY | null => {
    const found = legAt(along);
    if (!found) return null;
    const { at, angle } = alongLine(found.leg.line, found.at);
    const beyond = along - total();
    if (beyond > 0 && found.leg.line === way && way) return alongLine(way, Math.min(way.door, found.at + beyond)).at;
    return beyond <= 0 ? at : { x: at.x + Math.cos(angle) * beyond * (found.leg.to < found.leg.from ? -1 : 1), y: at.y + Math.sin(angle) * beyond * (found.leg.to < found.leg.from ? -1 : 1) };
  };
  const lookAt = (along: number): number => {
    if (way && isAround && total() - along < 1.2 * half) {
      const [here, door] = [placeAt(along)!, alongLine(way, way.door).at];
      const ahead = alongLine(way, Math.max(0, way.door - (CORNER + 1) * half)).angle;
      const off = Math.atan2(door.y - here.y, door.x - here.x) - ahead;
      return ahead + GLANCE * Math.atan2(Math.sin(off), Math.cos(off));
    }
    const [from, to] = [placeAt(along), placeAt(along + AHEAD * half)];
    return from && to && distance(from, to) > CLOSE ? Math.atan2(to.y - from.y, to.x - from.x) : head.at;
  };
  /** In front of the exit's door. If that one is right around a corner, they stop before the corner and look around it. */
  const stopOf = (line: Line) => {
    const stop = line.door - STOP * half;
    const bend = bendsOf(line).findLast((one) => one > stop && one < line.door);
    isAround = bend !== undefined;
    return bend === undefined ? stop : bend - CORNER * half;
  };
  const setPath = (rest: Rest) => {
    const { lead, join = 0 } = rest;
    way = rest.way;
    const stop = way ? Math.max(join, stopOf(way)) : 0;
    legs = [...(lead ? [lead] : []), ...(way ? [{ line: way, from: join, to: stop }] : [])];
    [far, goal] = [0, null];
    spot = legAt(0) && { line: legAt(0)!.leg.line, at: legAt(0)!.at };
  };
  const clamp = (along: number) => Math.min(total(), Math.max(0, along));
  const stepHere = () => {
    const found = legAt(far);
    if (!way || !found) return null;
    if (found.leg.line !== way || (legs.length > 1 && found.leg === legs[0] && long(legs[0]) - far > CLOSE)) return null;
    if (total() - far < 0.4 * half) return way.stretches.length - 1;
    const at = found.leg.line === way ? found.at : 0;
    const last = way.stretches.length - 2; // After it, they have arrived.
    const step = way.stretches.findIndex(([, to], i) => at < to - (i < last ? SOON * half : CLOSE));
    return step < 0 ? way.stretches.length - 1 : Math.min(step, Math.max(0, way.stretches.length - 2));
  };

  return {
    start(rest) {
      setPath({ ...rest, lead: undefined, join: 0 });
      [isIn, isAuto, speed, held, waiting] = [true, !still, 0, 0, null];
      Object.assign(head, { at: lookAt(0), speed: 0, pace: SPRING.usual });
      if (still) flight = 1;
    },
    leave() {
      [isIn, isAuto, held, goal] = [false, false, 0, null];
      if (still) flight = 0;
    },
    turn(rest, wait) {
      [goal, held] = [null, 0];
      waiting = { rest, left: still ? 0 : wait };
    },
    push(by) {
      if (waiting || !isIn) return;
      isAuto = false;
      goal = clamp((goal ?? far) + by);
    },
    hold(to) {
      if (!isIn) return;
      if (to !== 0) [isAuto, goal] = [false, null];
      held = to;
    },
    goTo(step) {
      if (!way || !isIn) return;
      isAuto = false;
      const last = legs[legs.length - 1];
      const before = total() - long(last);
      // The last turn can be right at the exit. Then it's a little before the end, or it would be the end.
      goal = step >= way.stretches.length - 1 ? total() : clamp(Math.min(total() - 0.5 * half, before + Math.max(0, way.stretches[step][0] + (step > 0 || legs.length > 1 ? 0.3 * half : 0) - last.from)));
    },
    here() {
      const found = legAt(clamp(far + (speed * TAU_MS) / 1000));
      return found ? { line: found.leg.line, at: found.at } : spot;
    },
    isIn: () => isIn,
    next(passed) {
      if (!still) flight = isIn ? Math.min(1, flight + passed / DOWN_MS) : Math.max(0, flight - passed / UP_MS);
      if (waiting && (waiting.left -= passed) <= 0) {
        const { rest } = waiting;
        waiting = null;
        speed = 0;
        setPath(rest);
        isAuto = !still;
        head.pace = SPRING.around;
      }
      const isReady = flight > DOWN && !waiting;
      const angle = lookAt(far);
      // The short way around. Straight back is over the right side.
      let off = Math.atan2(Math.sin(angle - head.at), Math.cos(angle - head.at));
      if (off < -Math.PI + 0.02) off += 2 * Math.PI;
      const isTurned = Math.abs(off) < 0.9;

      if (still) {
        if (goal !== null) far = goal;
        [goal, speed] = [null, 0];
        Object.assign(head, { at: lookAt(far), speed: 0 });
      } else {
        const left = total() - far;
        const corner = 1 - 0.45 * Math.min(1, Math.abs(off) / 0.8);
        const wanted = !isReady || !isTurned ? 0 : held !== 0 ? held * KEY_PACE : goal !== null ? Math.max(-MOST_PACE, Math.min(MOST_PACE, (goal - far) * 3.2)) : isAuto ? Math.min(PACE * corner, left * 1.7 + 0.1) : 0;
        speed += (wanted - speed) * (1 - Math.exp(-passed / TAU_MS));
        const before = far;
        far = clamp(far + (speed * passed) / 1000);
        if (far === before && (far === 0 || far === total())) speed = 0;
        if (goal !== null && Math.abs(goal - far) < CLOSE) [far, goal, speed] = [goal, null, 0];
        if (goal === null && wanted === 0 && Math.abs(speed) < CLOSE) speed = 0;
        // In small pieces, or a slow picture would throw the head around.
        for (let ms = passed; ms > 0; ms -= 8) {
          const t = Math.min(8, ms) / 1000;
          head.speed += (head.pace * head.pace * off - 2 * head.pace * head.speed) * t;
          head.at += head.speed * t;
          off -= head.speed * t;
        }
        if (Math.abs(off) < 0.02 && head.pace === SPRING.around) head.pace = SPRING.usual;
        if (Math.abs(off) < 1e-3 && Math.abs(head.speed) < 1e-3 && speed === 0) Object.assign(head, { speed: 0 });
      }

      const found = legAt(far);
      if (found) spot = { line: found.leg.line, at: found.at };
      const step = stepHere();
      const isFlying = flight !== Number(isIn);
      const isWalking = speed !== 0 || head.speed !== 0 || goal !== null || held !== 0 || waiting !== null || (isAuto && total() - far > CLOSE);
      return {
        stand: { at: spot ? alongLine(spot.line, spot.at).at : { x: 0, y: 0 }, angle: head.at, eye, pitch: PITCH },
        share: flight,
        step,
        isAlong: flight > DOWN && step !== null && way !== null && spot !== null && step < way.stretches.length - 1 && (step === 0 || spot.at - way.stretches[step][0] > TURNED * half),
        isBack: step === null && way !== null && legs.length > 1,
        isMoving: !still && (isFlying || (isIn && isWalking)),
      };
    },
  };
}

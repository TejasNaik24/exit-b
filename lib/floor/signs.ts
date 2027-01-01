import type { Plan, Ways } from "../motion/ways";
import { signWords } from "./names";
import type { XY } from "./types";

/** A sign that stands on the floor. They come with the most important one first. */
export type FloorSign = {
  id: string;
  kind: "you" | "exit" | "blocked" | "place" | "room";
  text: string;
  /** For the two ways out. */
  letter: "A" | "B" | null;
  isClosed: boolean;
  at: XY;
  /** For a room, which door of the floor it belongs to. */
  door: number | null;
};

export function signsOn({ sign, floor }: Plan, { a, b, blocked }: Ways, isBlocked: boolean, hasBlockedSign = false): FloorSign[] {
  const signs: FloorSign[] = floor.exits.map(({ id, at, kind, name }) => {
    const letter = id === a?.destination.id ? "A" : id === b?.destination.id ? "B" : null;
    const isClosed = isBlocked && letter === "A";
    return { id, kind: kind === "exit" || letter ? "exit" : "place", text: signWords({ kind, name }, letter) + (isClosed ? " closed" : ""), letter, isClosed, at, door: null };
  });
  // Right at the exit, its own sign says it already.
  const { blockage } = blocked;
  if (hasBlockedSign && blockage && !blockage.onExit) signs.push({ id: "blocked", kind: "blocked", text: "Blocked", letter: null, isClosed: false, at: blockage.at, door: null });
  const rank = ({ letter, kind }: FloorSign) => (letter ? (letter === "A" ? 0 : 1) : kind === "blocked" ? 2 : kind === "exit" ? 3 : 4);
  signs.sort((p, q) => rank(p) - rank(q));

  const you = floor.start ? [youAt(floor.start)] : [];
  const rooms = sign.doors.flatMap(({ label }, i): FloorSign[] =>
    label ? [{ id: `room ${i}`, kind: "room", text: label, letter: null, isClosed: false, at: floor.doors[i].at, door: i }] : []);
  return [...you, ...signs, ...rooms];
}

/** The sign where you stand. */
export const youAt = (at: XY): FloorSign => ({ id: "you", kind: "you", text: "You", letter: null, isClosed: false, at, door: null });

/** These have to be seen, also while the floor turns. So they may stand further away from their place. The others can be left out. */
export const isMust = ({ kind, letter }: FloorSign) => kind === "you" || kind === "blocked" || letter !== null;

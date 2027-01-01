import type { Blockage, Line } from "../floor/types";
import { part, quick, soft } from "./ease";
import type { Moment } from "./moment";

// From one way out to another. It can start from anything that's on the screen, so a press in the middle
// of a flip just changes where it goes. All times are in milliseconds.

const BLOCK_MS = 320;
const CLOSE_MS = 260;
const CLEAR_MS = 220;
const LIGHT_MS = 400; // At least. Usually it changes together with the lines.
const PULL_MS = [160, 300]; // At least, plus this for a whole line.
const RUN_MS = [300, 450];

/** What the floor shows when nothing moves. */
export type Rest = {
  way: Line | null;
  /** The exit it leads to. You can already be there, so it has no line. */
  exit: string | null;
  blockage: Blockage | null;
  closed: string | null;
  /** Exits that need stairs, for someone who can't use them. */
  unusable: string[];
};

export const atRest = ({ way, exit, blockage, closed, unusable }: Rest): Moment => ({
  drawn: 0, you: 1, lift: 1, straight: 1, tilt: 1, walls: 1, wave: 0, glow: 0,
  ways: way ? [{ line: way, from: 0, to: 1 }] : [],
  blockages: blockage ? [{ blockage, amount: 1 }] : [],
  closed: closed ? { [closed]: 1 } : {},
  unusable: Object.fromEntries(unusable.map((id) => [id, 1])),
  light: exit ? { [exit]: 1 } : {},
});

/** When each part starts and ends. */
function plan(from: Moment, to: Rest) {
  const old = Math.max(0, ...from.ways.filter(({ line }) => line !== to.way).map((way) => way.to));
  const isBlocking = to.blockage !== null && (from.blockages.find(({ blockage }) => blockage === to.blockage)?.amount ?? 0) < 1;
  const isClearing = from.blockages.some(({ blockage }) => blockage !== to.blockage);
  const shown = from.ways.find(({ line }) => line === to.way)?.to ?? 0;

  const pull = old > 0 && isBlocking ? BLOCK_MS - 40 : 0;
  const pulled = pull + (old > 0 ? PULL_MS[0] + PULL_MS[1] * old : 0);
  const close = pull + (pulled - pull) * 0.55;
  const run = pulled + (isClearing ? CLEAR_MS / 2 : 40) * Number(old > 0);
  const ran = run + (to.way && shown < 1 ? RUN_MS[0] + RUN_MS[1] * (1 - shown) : 0);
  const lit = Math.max(ran, pull + LIGHT_MS);
  const end = Math.max(lit, isBlocking ? BLOCK_MS : 0, isClearing ? pulled + CLEAR_MS : 0, close + CLOSE_MS);
  return { pull, pulled, close, run, ran, lit, end };
}

/** How long it takes until nothing moves anymore. */
export const settleMs = (from: Moment, to: Rest) => plan(from, to).end;

/** When the words should change: once the new line is on its way, so you have already seen why. */
export function wordsChangeMs(from: Moment, to: Rest) {
  const { pulled, run, ran } = plan(from, to);
  return to.way ? run + (ran - run) * 0.7 : pulled;
}

/** What is on the screen after this much time. */
export function settleAt(from: Moment, to: Rest, ms: number): Moment {
  const { pull, pulled, close, run, ran, lit, end } = plan(from, to);
  if (ms >= end) return atRest(to);
  const go = (now: number, goal: number, share: number) => now + (goal - now) * share;

  const ways = from.ways.map((way) => ({
    ...way,
    to: way.line === to.way ? go(way.to, 1, soft(part(ms, run, ran))) : go(way.to, 0, soft(part(ms, pull, pulled))),
  }));
  if (to.way && !ways.some(({ line }) => line === to.way)) ways.push({ line: to.way, from: 0, to: soft(part(ms, run, ran)) });

  const blockages = from.blockages.map(({ blockage, amount }) => ({
    blockage,
    amount: blockage === to.blockage ? go(amount, 1, quick(part(ms, 0, BLOCK_MS))) : go(amount, 0, soft(part(ms, pulled, pulled + CLEAR_MS))),
  }));
  if (to.blockage && !blockages.some(({ blockage }) => blockage === to.blockage)) {
    blockages.push({ blockage: to.blockage, amount: quick(part(ms, 0, BLOCK_MS)) });
  }

  const each = (now: Record<string, number>, goals: (string | null)[], share: (isGoal: boolean) => number) => {
    const ids = new Set([...Object.keys(now), ...goals.filter((id) => id !== null)]);
    const at = (id: string) => go(now[id] ?? 0, Number(goals.includes(id)), share(goals.includes(id)));
    return Object.fromEntries([...ids].map((id) => [id, at(id)] as const).filter(([, value]) => value !== 0));
  };
  // One light goes out with its door. Only then the next one comes on, with its line. So for a moment there's none.
  const isGoing = Object.entries(from.light).some(([id, share]) => id !== to.exit && share > 0);
  const going = soft(part(ms, close, close + CLOSE_MS));
  const coming = soft(part(ms, isGoing ? Math.max(run, close + CLOSE_MS) : run, lit));
  return {
    ...from,
    ways: ways.filter((way) => way.to > 0),
    blockages: blockages.filter(({ amount }) => amount > 0),
    closed: each(from.closed, [to.closed], () => going),
    unusable: each(from.unusable, to.unusable, () => soft(part(ms, pull, lit))),
    light: each(from.light, [to.exit], (isOn) => (isOn ? coming : going)),
  };
}

import { fromLine } from "../floor/geometry";
import type { Blockage, Line, XY } from "../floor/types";
import { part, soft } from "./ease";
import type { Moment } from "./moment";

// From one way out to another. It can start from anything that's on the screen, so a press in the middle
// of a flip just changes where it goes. All times are in milliseconds.
//
// The one everybody sees: something falls into the way, in red light. From there the strip goes out, back to you and on to the exit,
// and the exit's sign dies. Then it's dark for a breath. Then the other strip runs out from you, and its sign comes on.

const BLOCK_MS = 420;
const DIE_MS = [200, 530]; // At least, plus this for a whole strip.
const CLEAR_MS = 380;
const BREATH_MS = { blocked: 440, cleared: 300, none: 40 };
const RUN_MS = [350, 950];
const LIGHT_MS = 300;
const LEAST_MS = 260; // Nothing that someone should see changes faster.
const BESIDE = 1.5; // Floor units. What stands this close to a strip blocks it.

/** What the floor shows when nothing moves. */
export type Rest = {
  way: Line | null;
  /** The exit it leads to. You can already be there, so it has no line. */
  exit: string | null;
  blockage: Blockage | null;
  closed: string | null;
  /** Exits that need stairs, for someone who can't use them. */
  unusable: string[];
  /** For someone who has already walked along another way: the piece of it they have to go back, as distances walked. So `to` is smaller. */
  lead?: { line: Line; from: number; to: number };
  /** Where they get onto this way then, as a distance walked. */
  join?: number;
};

type Way = Moment["ways"][number];

/** The pieces that are lit once the light has come this far, counted from where you are. */
function litUpTo({ way, lead, join = 0 }: Rest, covered: number): Way[] {
  const back = lead ? lead.from - lead.to : 0;
  const pieces: Way[] = [];
  if (way && covered > back) pieces.push({ line: way, from: join / way.length, to: Math.min(1, (join + covered - back) / way.length) });
  if (lead && covered > 0 && back > 0) pieces.unshift({ line: lead.line, from: (lead.from - Math.min(back, covered)) / lead.line.length, to: lead.from / lead.line.length, back: true });
  return pieces;
}
const longOf = ({ way, lead, join = 0 }: Rest) => (way ? way.length - join : 0) + (lead ? lead.from - lead.to : 0);

export const atRest = (rest: Rest): Moment => ({
  drawn: 0, you: 1, lift: 1, straight: 1, tilt: 1, walls: 1, wave: 0, glow: 0,
  ways: litUpTo(rest, longOf(rest)),
  blockages: rest.blockage ? [{ blockage: rest.blockage, amount: 1 }] : [],
  closed: rest.closed ? { [rest.closed]: 1 } : {},
  unusable: Object.fromEntries(rest.unusable.map((id) => [id, 1])),
  light: rest.exit ? { [rest.exit]: 1 } : {},
});

const isNear = (p: number, q: number) => Math.abs(p - q) < 1e-6;

/** What of the old light belongs to the new way too. `covered`: how far it goes from you. `rest`: a piece further on. Everything else goes out. */
function sort(ways: Way[], to: Rest) {
  const { way, lead, join = 0 } = to;
  const onWay = ways.filter(({ line, back }) => line === way && !back);
  const near = onWay.find(({ line, from }) => isNear(from, join / line.length));
  const onLead = lead && ways.find((one) => one.back && one.line === lead.line && isNear(one.to, lead.from / lead.line.length));
  const back = lead ? lead.from - lead.to : 0;
  const behind = onLead ? (onLead.to - onLead.from) * onLead.line.length : 0;
  const covered = lead && behind < back - 1e-6 ? behind : back + (near ? (near.to - near.from) * way!.length : 0);
  const further = onWay.filter((one) => one !== near);
  return { covered, further, dying: ways.filter((one) => one !== near && one !== onLead && !further.includes(one)) };
}

/** When each part starts and ends. */
function plan(from: Moment, to: Rest) {
  const { covered, dying } = sort(from.ways, to);
  const long = longOf(to);
  const isBlocking = to.blockage !== null && (from.blockages.find(({ blockage }) => blockage === to.blockage)?.amount ?? 0) < 1;
  const isClearing = from.blockages.some(({ blockage }) => blockage !== to.blockage);
  const old = Math.min(1, dying.reduce((sum, one) => sum + one.to - one.from, 0));
  const isGoing = old > 0 || Object.entries(from.light).some(([id, share]) => id !== to.exit && share > 0);

  const die = isGoing && isBlocking ? BLOCK_MS : 0;
  const died = die + (isGoing ? DIE_MS[0] + DIE_MS[1] * old : 0);
  const clear = die + (died - die) * 0.5;
  const run = died + (isGoing ? (isBlocking ? BREATH_MS.blocked : BREATH_MS.cleared) : BREATH_MS.none);
  const ran = run + (covered < long - 1e-6 ? RUN_MS[0] + RUN_MS[1] * (1 - covered / long) : 0);
  const isComing = to.exit !== null && (from.light[to.exit] ?? 0) < 1;
  const light = Math.max(run, ran - LIGHT_MS / 2);
  // The sign dies when the dark gets to it.
  const shut = die + (died - die) * 0.45;
  const isShut = Math.max(died, shut + LEAST_MS);
  const colored = Math.max(run, die + LEAST_MS);
  const isChanging = Object.keys(from.closed).some((id) => id !== to.closed) || (to.closed !== null && (from.closed[to.closed] ?? 0) < 1);
  const isColoring = to.unusable.length !== Object.keys(from.unusable).length || to.unusable.some((id) => (from.unusable[id] ?? 0) < 1);
  const end = Math.max(ran, isGoing || isChanging ? isShut : 0, isColoring ? colored : 0, isComing ? light + LIGHT_MS : 0, isBlocking ? BLOCK_MS : 0, isClearing ? clear + CLEAR_MS : 0, run);
  return { die, died, clear, shut, isShut, colored, run, ran, light, end };
}

/** How long it takes until nothing moves anymore. */
export const settleMs = (from: Moment, to: Rest) => plan(from, to).end;

/** When the words should change: once the new strip is on its way, so you have already seen why. */
export function wordsChangeMs(from: Moment, to: Rest) {
  const { run, ran } = plan(from, to);
  return run + (ran - run) * 0.15;
}

/** When it's dark. Someone who stands in the hallway turns around then. */
export const darkMs = (from: Moment, to: Rest) => plan(from, to).died;

/** What is on the screen after this much time. */
export function settleAt(from: Moment, to: Rest, ms: number): Moment {
  const { die, died, clear, shut, isShut, colored, run, ran, light, end } = plan(from, to);
  if (ms >= end) return atRest(to);
  const go = (now: number, goal: number, share: number) => now + (goal - now) * share;

  const { covered, further, dying } = sort(from.ways, to);
  const gone = soft(part(ms, die, died));
  // Evenly past door after door, and only the start and the end are soft.
  const ahead = part(ms, run, ran);
  const ways = [
    ...merged(litUpTo(to, go(covered, longOf(to), 0.55 * ahead + 0.45 * soft(ahead))), further),
    ...(gone < 1 ? dying.flatMap((one) => dyingAt(one, to.blockage && cutAt(one, to.blockage.at), gone)) : []),
  ];

  const fall = part(ms, 0, BLOCK_MS);
  const blockages = from.blockages.map(({ blockage, amount }) => ({
    blockage,
    amount: blockage === to.blockage ? go(amount, 1, fall * fall) : go(amount, 0, soft(part(ms, clear, clear + CLEAR_MS))),
  }));
  if (to.blockage && !blockages.some(({ blockage }) => blockage === to.blockage)) blockages.push({ blockage: to.blockage, amount: fall * fall });

  const each = (now: Record<string, number>, goals: (string | null)[], share: (isGoal: boolean) => number) => {
    const ids = new Set([...Object.keys(now), ...goals.filter((id) => id !== null)]);
    const at = (id: string) => go(now[id] ?? 0, Number(goals.includes(id)), share(goals.includes(id)));
    return Object.fromEntries([...ids].map((id) => [id, at(id)] as const).filter(([, value]) => value !== 0));
  };
  const going = soft(part(ms, shut, isShut));
  const coming = soft(part(ms, light, light + LIGHT_MS));
  return {
    ...from,
    ways: ways.filter((way) => way.to > way.from),
    blockages: blockages.filter(({ amount }) => amount > 0),
    closed: each(from.closed, [to.closed], () => going),
    unusable: each(from.unusable, to.unusable, () => soft(part(ms, die, colored))),
    light: each(from.light, [to.exit], (isOn) => (isOn ? coming : going)),
  };
}

/** Where something stands in the way, as a share of the line. null if that's not in this piece. */
function cutAt({ line: { points, walked, length }, from, to }: Way, at: XY): number | null {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const { along, right } = fromLine(at, { a, b });
    const share = (walked[i - 1] + along) / length;
    if (Math.abs(right) < BESIDE && along >= 0 && along <= Math.hypot(b.x - a.x, b.y - a.y) && share > from && share < to) return share;
  }
  return null;
}

/** It goes out from what blocks it, both ways. Without anything there, it goes back to where it came from. */
function dyingAt(way: Way, cut: number | null, gone: number): Way[] {
  const { from, to } = way;
  if (gone === 0) return [way];
  if (cut === null) return [{ ...way, to: to - (to - from) * gone }];
  return [{ ...way, to: cut - (cut - from) * gone }, { ...way, from: cut + (to - cut) * gone }];
}

/** When the light gets to a piece that is still on, both are one. */
function merged(lit: Way[], further: Way[]): Way[] {
  const way = lit.find(({ back }) => !back);
  let to = way?.to ?? 0;
  const left = further.filter((one) => {
    if (!way || one.from > to) return true;
    to = Math.max(to, one.to);
    return false;
  });
  return [...lit.map((one) => (one === way ? { ...one, to } : one)), ...left];
}

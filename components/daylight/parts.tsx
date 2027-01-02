import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { FloorSign } from "@/lib/floor/signs";
import type { Step } from "@/lib/sign/route";

/** The B stands in a patch of light, like the one you take on the floor. */
export const Logo = () => <Link href="/" className="logo">Exit <b className="patch">B</b></Link>;

/** Where the way leads: "This way to Exit A." The letter stands in its patch of light, like in the logo. */
export function Lead({ words, letter }: { words: string; letter: "A" | "B" }) {
  const at = words.lastIndexOf(letter);
  return <>{words.slice(0, at)}<b className="patch">{letter}</b><span className="end-of">{words.slice(at + 1)}</span></>;
}

// What you can press looks like it: a black slab for the main thing, white plates for the rest, and underlined words for small things.
// Nothing has an outline. Plates stand off the wall, and their shadow falls away from the open door.
type Button = ButtonHTMLAttributes<HTMLButtonElement>;
export const Quiet = ({ children, ...rest }: Button) => <button type="button" className="quiet" {...rest}><span>{children}</span></button>;
/** Opens something on this page, and closes it again. So it has a small arrow that points down, and no line under its words. */
export const Opener = ({ isOpen, children, ...rest }: Button & { isOpen: boolean }) => (
  <button type="button" className="opener" aria-expanded={isOpen} {...rest}><span>{children}</span><svg viewBox="0 0 12 8" aria-hidden><path d="M1 1.2 6 6.2 11 1.2" /></svg></button>
);

/** A way out as you see it: a doorway with its sign above it. It opens when it's your way, and shuts when it's blocked. The light on the page comes out of it. */
const Doorway = ({ letter, children }: { letter: "A" | "B" | null; children: ReactNode }) => (
  <span className="way" data-door={letter ?? undefined}>{children}<span className="doorway"><i /></span></span>
);

/** A sign on the floor. `isShut`: no way out for this person, so its door stays shut. */
export function Tag({ text, kind, isClosed, letter, isShut = false }: FloorSign & { isShut?: boolean }) {
  const tag = <span className="tag" data-kind={kind} data-letter={letter} data-closed={isClosed || isShut || undefined}>{text}</span>;
  return letter || isShut ? <Doorway letter={letter}>{tag}</Doorway> : tag;
}

type Way = { destination: { id: string } } | null;
/** Without any way out, the signs on the floor have no letters. But the words still call them Exit A and Exit B, so they do too. */
export const shutName = ({ id, letter }: FloorSign, { a, b }: { a: Way; b: Way }) =>
  letter ? null : id === a?.destination.id ? "Exit A" : id === b?.destination.id ? "Exit B" : null;

/** The two exits. Each has its own small door, and the one you take stands open. */
export const Ways = ({ ways }: { ways: { id: string; isOn: boolean; isOff: boolean; press(): void; words: string; note: string }[] }) => (
  <div role="group" aria-label="Exits" className="ways">
    {ways.map(({ id, isOn, isOff, press, words, note }) => (
      <button key={id} type="button" aria-pressed={isOn} disabled={isOff} onClick={press}><span className="small-door"><i /></span><span><b>{words}</b> <small>{note}</small></span></button>
    ))}
  </div>
);

/** A light switch. Its rocker tips over, and it says "On" or "Off". */
export const Switch = ({ isOn, set, children }: { isOn: boolean; set(isOn: boolean): void; children: ReactNode }) => (
  <label className="plate switch">
    <input type="checkbox" role="switch" checked={isOn} onChange={({ target }) => set(target.checked)} />
    <span className="rocker" aria-hidden><i /></span>
    <span>{children}<small aria-hidden>{isOn ? "On" : "Off"}</small></span>
  </label>
);

// The arrow of real safety signs (ISO 3864-3), pointing right. Its arm ends are cut flat.
const STRAIGHT = "M0 30.5H53.5L21.5 0H54.3L100 43.2 54.3 86.3H21.5L53.5 55.9H0Z";
// The same one, bent back to where you came from.
const AROUND = "M111 98V43A43 43 0 0 0 25 43V61.1L.5 35.5V61.5L35 98 69.5 61.5V35.5L45 61.1V43A23 23 0 0 1 91 43V98Z";
const TURNS: Partial<Record<Step["turn"], number>> = { right: 0, left: 180, straight: -90, out: -90, "keep-left": -135, "keep-right": -45 };

/** An arrow to the right comes after the words, every other one before them. */
export const pointsRight = (turn: Step["turn"]) => turn === "right" || turn === "keep-right";

/** None when you've arrived. `isMirrored`: you turn around over your right side. */
export function Arrow({ turn, isMirrored }: { turn: Step["turn"]; isMirrored?: boolean }) {
  if (turn === "around") return <svg className="arrow" viewBox="5 -6 102 112" aria-hidden><path d={AROUND} transform={isMirrored ? "matrix(-1 0 0 1 112 0)" : undefined} /></svg>;
  return turn in TURNS ? <svg className="arrow" viewBox="0 -6.85 100 100" aria-hidden><path d={STRAIGHT} transform={`rotate(${TURNS[turn]} 50 43.15)`} /></svg> : null;
}

/** Japanese words get a font that has them. */
export const Mixed = ({ text }: { text: string }) =>
  text.replace(/(^|[\s([])'/g, "$1‘").replaceAll("'", "’").split(/([\u3040-\u30ff\u3400-\u9fff]+)/).map((part, i) => (i % 2 ? <span key={i} lang="ja">{part}</span> : part));

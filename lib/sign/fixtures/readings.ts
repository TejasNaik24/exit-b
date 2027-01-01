import { parseSign, type Sign, type SignReading } from "../schema";
import firstScore from "./first-score.json";
import { MADE_UP } from "./made-up";
import secondScore from "./second-score.json";

// Real answers from Gemini, saved without the photos, and the hand-made ones. Only for tests and private pages.

type Saved = {
  /** The photo at 1600 pixels on its longest side, as the app uses it. */
  size: { width: number; height: number };
  seconds: number;
  reading: SignReading;
};
export type Reading = Saved & { name: string; sign: Sign };

const check = (set: string, saved: Record<string, Saved>): Reading[] =>
  Object.entries(saved).map(([name, each]) => ({ ...each, name: `${set}/${name}`, sign: parseSign(each.reading) }));

/** 15 readings from gemini-helium ("first/01-japan-hotel") and 9 from gemini-helium@low ("second/01-japan-hotel"). */
export const SAVED: Reading[] = [
  ...check("first", firstScore as unknown as Record<string, Saved>),
  ...check("second", secondScore as unknown as Record<string, Saved>),
];

export const MADE_UP_READINGS: Reading[] = Object.entries(MADE_UP).map(([name, each]) => ({
  ...each,
  name: `made-up/${name}`,
  seconds: 50,
  sign: parseSign(each.reading),
}));

export const ALL: Reading[] = [...SAVED, ...MADE_UP_READINGS];

/** Finds a reading by the start of its name, such as "first/15". */
export function reading(start: string): Reading {
  const found = ALL.find(({ name }) => name.startsWith(start));
  if (!found) throw new Error(`No reading starts with "${start}"`);
  return found;
}

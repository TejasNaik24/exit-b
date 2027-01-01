import signs from "../test-set.json";

/** One sign we know the right answer for. The answers are for people to judge by, and never go to Gemini. */
export type TestSign = {
  file: string;
  url: string;
  /** The page the photo came from. Wikimedia files don't need it, see `sourcePage`. */
  source?: string;
  author: string;
  license: string;
  answer: string;
  /** What should be left when the answer is blocked. null when there is no route to begin with. */
  backup: string | null;
  note?: string;
};

export const testSet: TestSign[] = signs;

export const sourcePage = ({ source, url }: TestSign) =>
  source ?? `https://commons.wikimedia.org/wiki/File:${url.slice(url.lastIndexOf("/") + 1)}`;

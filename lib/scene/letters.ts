import type { Rect } from "../floor/types";

// The rooms' numbers as pictures. They are drawn once, big, and after that they can lie on the floor at any angle.

/** As CSS writes them: `600` and `"Afacad", sans-serif`. */
export type Font = { weight: string; family: string };

const USUAL = 96; // Pixels for a font of height 1.
const LINE = 1.15; // How high the box around a text is.
const WIDEST = 1024;
const APART = 4; // Pixels, so none shows up at the edge of another one.
const PATIENCE = 1000; // ms. A font that isn't there by then is missing for some other reason.

export type Letters = {
  canvas: HTMLCanvasElement;
  /** Where each text is in the picture, from 0 to 1. */
  boxes: Rect[];
  /** How big each box is, for a font of height 1. */
  sizes: { width: number; height: number }[];
};

/** All texts in one picture, white on nothing. `size` is how many pixels a font of height 1 gets. */
export function lettersOf(texts: string[], { weight, family }: Font, size = USUAL): Letters {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d")!;
  const font = `${weight} ${size}px ${family}`;
  pen.font = font;
  const { boxes, width, height } = shelve(texts.map((text) => Math.ceil(pen.measureText(text).width) + 2), Math.ceil(size * LINE), WIDEST);
  Object.assign(canvas, { width, height });
  Object.assign(pen, { font, fillStyle: "#ffffff", textAlign: "center", textBaseline: "alphabetic" });
  texts.forEach((text, i) => {
    const { x, y, width, height } = boxes[i];
    pen.fillText(text, x + width / 2, y + height / 2 + size * baseline(pen, size));
  });
  return {
    canvas,
    boxes: boxes.map((box) => ({ x: box.x / width, y: box.y / height, width: box.width / width, height: box.height / height })),
    sizes: boxes.map((box) => ({ width: box.width / size, height: box.height / size })),
  };
}

/** How far below the middle of a digit its baseline is, for a font of height 1. So numbers stand exactly in the middle. */
export function baseline(pen: CanvasRenderingContext2D, size: number): number {
  const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = pen.measureText("0");
  return (up - down) / 2 / size;
}

/** Waits until the font is there, so the numbers don't end up in another one. */
export const fontIsThere = ({ weight, family }: Font, text: string): Promise<unknown> =>
  Promise.race([document.fonts.load(`${weight} ${USUAL}px ${family}`, text), new Promise((done) => setTimeout(done, PATIENCE))]).catch(() => {});

/** Places for boxes of the same height, row by row. */
export function shelve(widths: number[], height: number, widest: number): { boxes: Rect[]; width: number; height: number } {
  const width = Math.max(widest, ...widths);
  let [x, y] = [0, 0];
  const boxes = widths.map((each) => {
    if (x > 0 && x + each > width) [x, y] = [0, y + height + APART];
    const box = { x, y, width: each, height };
    x += each + APART;
    return box;
  });
  return { boxes, width, height: y + height };
}

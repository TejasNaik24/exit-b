import type { Piece } from "./events";

/**
 * Takes JSON in any cuts and hands out each value of the outer object as soon as it's complete. The lists named in
 * `lists` come item by item. Broken JSON never throws: nothing more is handed out.
 */
export function createPieceReader(lists: readonly string[], onPiece: (piece: Piece) => void): (more: string) => void {
  let text = "";
  let at = 0;
  let depth = 0;
  let start = -1; // where the current key, value or item begins, -1 between them
  let key: string | null = null;
  let inList = false;
  let index = 0;
  let inString = false;
  let escaped = false;
  let over = false;

  function finish(end: number) {
    let value: unknown;
    try {
      value = JSON.parse(text.slice(start, end));
    } catch {
      over = true;
      return;
    }
    start = -1;
    if (inList) {
      onPiece({ type: "item", list: key!, index: index++, value });
    } else if (key === null) {
      key = String(value);
    } else {
      onPiece({ type: "value", key, value });
      key = null;
    }
  }

  function step(char: string) {
    const level = inList ? 2 : 1;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') {
        inString = false;
        if (depth === level) finish(at + 1);
      }
    } else if (depth === 0) {
      if (char === "{") depth = 1;
    } else if (char === '"') {
      inString = true;
      if (start < 0) start = at;
    } else if (char === "{" || char === "[") {
      if (char === "[" && start < 0 && !inList && key !== null && lists.includes(key)) {
        inList = true;
        index = 0;
      } else if (start < 0) start = at;
      depth++;
    } else if (char === "}" || char === "]") {
      if (start >= 0 && depth === level) finish(at); // a number, true, false or null ends here
      depth--;
      if (depth === 0) over = true;
      else if (inList && depth === 1) {
        inList = false;
        key = null;
      } else if (start >= 0 && depth === level) finish(at + 1);
    } else if (", \n\r\t".includes(char)) {
      if (start >= 0 && depth === level) finish(at);
    } else if (char !== ":" && start < 0) start = at;
  }

  return (more) => {
    text += more;
    for (; !over && at < text.length; at++) step(text[at]);
  };
}

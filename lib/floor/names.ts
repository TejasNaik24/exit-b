import type { NodeKind, Sign } from "../sign/schema";

// An exit's name is worth saying only if it's short and tells it apart from the others. Many signs just
// call theirs "EXIT", and on the hotel both have the same long name, half of it in Japanese.
// People still see what is printed in the photo.

const LONGEST = 14;
const SAYS_ONLY_EXIT = /^((fire|emergency) )?(exit|escape)$|^notausgang$|^uscita di emergenza$/i;
const PLACES: ReadonlySet<NodeKind> = new Set(["exit", "stairs", "refuge"]);

/** The same sign with plain names for its exits, or none. Use it before finding routes. */
export function plainNames(sign: Sign): Sign {
  const labels = sign.nodes.map(({ label }) => label);
  const isUseful = (label: string) => {
    const isShared = labels.indexOf(label) !== labels.lastIndexOf(label);
    return label.length <= LONGEST && !isShared && !SAYS_ONLY_EXIT.test(label.trim());
  };
  return {
    ...sign,
    nodes: sign.nodes.map((node) => {
      if (!PLACES.has(node.kind) || node.label === null) return node;
      return { ...node, label: isUseful(node.label) ? quietly(node.label) : null };
    }),
  };
}

/** "STAIR 2" becomes "Stair 2". Short codes like "S2" and names in lower case stay as they are. */
function quietly(label: string) {
  const isShouting = label === label.toUpperCase() && /\p{Lu}{4}/u.test(label);
  return isShouting ? label.toLowerCase().replace(/(^|\s)\S/g, (start) => start.toUpperCase()) : label;
}

/** What a design can change about the floor. Colors are written like #e8e8e6. Lengths are in floor units. */
export type Look = {
  floor: string;
  /** The sides of the walls, and their tops. */
  wall: string;
  wallTop: string;
  /** Only the line to the exit and the exits themselves have this color. An exit that's no use to this person looks like any other door. */
  wayOut: string;
  you: string;
  blocked: string;
  /** What Gemini found, while it's still drawn on the photo. */
  found: string;
  /** The wave that looks for the exits. It also runs where there's no way out, so never in that color. Left out: like `found`. */
  wave?: string;
  /** An exit that nobody gets to anymore. Left out: like `blocked`. */
  closed?: string;
  /** How much of the printed map stays visible on the floor, from 0 to 1. */
  print: number;
  /** The same for a map without printed rooms. There, nothing else would fill the floor. Left out: like `print`. */
  printAlone?: number;
  wallHeight: number;
  wallWidth: number;
  /** How thick the plate under the building is. */
  plate: number;
  lineWidth: number;
  /** How dark corners get that see little of the sky, and the shadows from the light of the exit. From 0 to 1. */
  sky: number;
  sun: number;
  /** How high the light stands. In radians above the floor. Low light makes long shadows. */
  sunHeight: number;
  /** How dark the shadow is that the whole building throws on the page, away from the exit. 0: none. */
  cast: number;
  /** How much light comes in through the door of the exit, and how far it shines straight ahead. It also runs through the hallways, weaker after every corner. */
  doorLight: number;
  doorLightReach: number;
  /** The steps where a way out ends at stairs, as lines in this color. Use it with `print: 0`: on paper they're already there. Left out: none. */
  stairs?: string;
  /** How dark the soft shadow right around the building is, from 0 to 1. */
  nearShadow?: number;
  /** The floor of the hallways. Left out: the same as everywhere. */
  hall?: string;
  /**
   * The rooms' numbers in this color, sharp, in the font of the <Floor> element. They lie where no wall hides them. Use it with `print: 0`.
   * Left out, or where the map has no printed rooms: signs at the doors.
   */
  numbers?: string;
};

/** No design at all, just to see that everything is right. */
export const GREY: Look = {
  floor: "#f4f4f3",
  wall: "#dcdcdb",
  wallTop: "#ffffff",
  wayOut: "#0a8f4d",
  you: "#1464f4",
  blocked: "#d3311f",
  found: "#111111",
  print: 0.35,
  wallHeight: 2,
  wallWidth: 0.5,
  plate: 0.9,
  lineWidth: 1.1,
  sky: 0.55,
  sun: 0.16,
  sunHeight: 0.75,
  cast: 0,
  doorLight: 0,
  doorLightReach: 30,
  nearShadow: 0.28,
};

/**
 * Daylight: light comes in through the open exit, and everything else is in the shade. The floor is dark enough that the lit hallway stands out,
 * and light enough that the green line keeps 3 to 1 everywhere. The walls are low, so you see into every room. What's lit are their tops.
 */
export const DAYLIGHT: Look = {
  floor: "#b6bfc5",
  hall: "#a7b1b8",
  wall: "#566874",
  wallTop: "#ffffff",
  wayOut: "#00632f",
  you: "#0b57d0",
  blocked: "#a01016",
  closed: "#333d44",
  found: "#12181c",
  numbers: "#12181c",
  stairs: "#6d7d89",
  print: 0,
  printAlone: 0.5,
  wallHeight: 1.4,
  wallWidth: 0.6,
  plate: 0.9,
  lineWidth: 2,
  sky: 0.05,
  sun: 0.2,
  sunHeight: 0.45,
  cast: 0.34,
  nearShadow: 0,
  doorLight: 1.25,
  doorLightReach: 240,
};

/** Lights out: the same dark look for browsers that only get the plan. In 3D, the light does all of this. */
export const NIGHT: Look = {
  ...DAYLIGHT,
  floor: "#0c1013",
  hall: "#151b1f",
  wall: "#2c353b",
  wallTop: "#4b565e",
  wayOut: "#1fd873",
  you: "#ffffff",
  blocked: "#ff4433",
  closed: "#39434a",
  found: "#ffffff",
  numbers: "#a9b3b9",
  stairs: "#4b565e",
  printAlone: 0,
  sun: 0,
  cast: 0,
  doorLight: 0,
};

/** How wide the line of a step is, in pixels. */
export const STEP = 1.5;
/** How white the arrows on that line are, from 0 to 1. */
export const ARROW = 0.7;
/** How wide the rest of the line is while one step stands out. It keeps its color, because a paler one would be hard to see. */
export const THIN = 0.4;
/** Half the width of what's found on the photo, in pixels. Ways out are squares, the rest is round. */
export const MARK = { you: 8, exit: 6, other: 3.5 };

/** A color of a look as red, green and blue from 0 to 255. */
export const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const NEAR_LIGHT = 40; // Without printed walls, nothing else keeps the light of the door off the paper.
const USUAL_HALF_WIDTH = 1.9; // The hallway the sizes of a look are made for.

/** The same look with walls and lines that fit the floor's hallways. In a narrow one, a high wall would hide the line. `hasRooms`: the map's own walls are there. */
export function fitLook(look: Look, halfWidth: number, hasRooms = true): Look {
  const share = Math.min(1, Math.max(0.35, halfWidth / USUAL_HALF_WIDTH));
  return {
    ...look,
    print: hasRooms ? look.print : (look.printAlone ?? look.print),
    doorLightReach: hasRooms ? look.doorLightReach : Math.min(look.doorLightReach, NEAR_LIGHT),
    wallHeight: look.wallHeight * share,
    wallWidth: look.wallWidth * Math.max(0.5, share),
    lineWidth: look.lineWidth * Math.max(0.5, share),
  };
}

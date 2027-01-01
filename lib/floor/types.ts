import type { NodeKind } from "../sign/schema";

// Shared by everything that turns a reading into a floor.
//
// "Photo pixels" are pixels of the photo at 1600 on its longest side, x to the right and y down.
// "Floor units" are 1% of the longer side of the straightened map, in the same directions. Plain numbers
// only, so a worker can send them and a file can hold them.

export type XY = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type XYZ = [number, number, number];

/** A 3x3 matrix, row by row. Use `move` to apply it. */
export type Matrix = number[];

/** How to get from the photo to the floor and back. */
export type Straight = {
  toFloor: Matrix;
  toPhoto: Matrix;
  width: number;
  depth: number;
  /** false: the map's corners couldn't be trusted, so this is a plain box without perspective. */
  tilted: boolean;
};

export type Wall = { a: XY; b: XY };

/** How bright the paper is, so glare and shadows can be evened out. */
export type PaperLight = {
  columns: number;
  rows: number;
  /** 0 to 1 for each tile, row by row, across the whole photo. */
  paper: number[];
  /** 0 to 1. This dark counts as black. */
  black: number;
  /** The sign is light on dark and has to be turned around. */
  swap: boolean;
};

/** What our own code found in the photo. */
export type Picture = {
  /** Straightened once more, by the printed walls. */
  straight: Straight;
  light: PaperLight;
  /** The printed walls in floor units, or null when they have gaps or don't fit the reading. */
  walls: Wall[] | null;
  /** Half the width of a hallway, measured between the printed walls. */
  halfWidth: number | null;
  /** The shape of the building, without legend and empty paper. */
  outline: XY[] | null;
};

export type FloorExit = {
  id: string;
  kind: NodeKind;
  /** Its door. */
  at: XY;
  /** Where the way ends: at the stairs behind the door. For every other exit, that's the door itself. */
  place: XY;
  /** Where someone turns between the last hallway and `place`. Almost always nowhere. */
  corners: XY[];
  /** The direction someone walks out, in radians. 0 is to the right, a quarter turn is down. */
  angle: number;
  /** How wide the opening in the wall is. */
  width: number;
  name: string | null;
  needsStairs: boolean | null;
  /** Only these get the color of the way out. The others are elevators, refuges, and stairs nobody is sent to. */
  isWayOut: boolean;
};

/** `angle` is the direction of the wall the door is in, with the hallway on its right. */
export type FloorDoor = {
  at: XY;
  angle: number;
  width: number;
  /** The printed wall has a gap here. That says better than Gemini where the door is. */
  isPrinted: boolean;
};

export type Floor = {
  straight: Straight;
  halfWidth: number;
  /** The edge of the plate everything stands on: the building's shape, or the map's own rectangle if that isn't known. */
  outline: XY[];
  hallways: { from: string; to: string; a: XY; b: XY }[];
  walls: Wall[];
  /** Whether the walls are the printed ones. If not, they only run along the hallways. */
  hasRooms: boolean;
  /** In the order of `sign.doors`. */
  doors: FloorDoor[];
  exits: FloorExit[];
  /** Where you stand, or null without a dot. */
  start: XY | null;
  /** Where you step into the hallway. The same as `start` if you are in one. */
  entry: XY | null;
  /** The same things where Gemini saw them. The floor starts out like this, and folds back to it. */
  seen: { hallways: [XY, XY][]; doors: XY[]; exits: XY[]; start: XY | null };
};

/** A way out as it is drawn on the floor. */
export type Line = {
  /** From where you stand to where the way ends, with rounded corners. */
  points: XY[];
  /** The same points where Gemini saw them. */
  seen: XY[];
  /** How far you have walked at each point. Counted along the middle of the hallway, so a rounded corner saves nothing. */
  walked: number[];
  length: number;
  /** How far the exit's door is. The same as `length`, unless there are stairs behind it. */
  door: number;
  /** The first part, from a room to the hallway. 0 if you stand in a hallway. */
  room: number;
  /** Which part each step of the route covers, as distances walked. */
  stretches: [number, number][];
};

/** How far every place is from where you stand, along the hallways. */
export type Wave = {
  /** The furthest it gets. */
  reach: number;
  /** Pieces of hallway. The wave runs through each one from `a` to `b`. */
  hallways: { a: XY; b: XY; atA: number; atB: number }[];
  /** When it gets to each exit, by ID. */
  exits: Record<string, number>;
  /** The exits it can't get to. */
  lost: string[];
};

/** What is in the way. `angle` is the direction you walk there, `along` how far it is, and `wide` how far it reaches across. */
export type Blockage = { at: XY; angle: number; along: number; onExit: boolean; wide: number };

/** How someone looks at the floor. */
export type View = {
  /** In radians. 0 is the way the sign hangs on the wall. */
  turn: number;
  /** In radians. 0 is straight from above. */
  tilt: number;
  /** 1 shows everything. */
  zoom: number;
  /** The place on the floor that stays where it is while zooming. */
  focus: XY;
};

/** x is right and y is up. z comes toward the viewer, so it's the floor's y. */
export type Camera = {
  position: XYZ;
  right: XYZ;
  up: XYZ;
  back: XYZ;
  /** In radians, over the full height of the screen. */
  fov: number;
  /** How far the picture is shifted, in screen pixels, so that it's in the middle of the free space. */
  offset: [number, number];
};

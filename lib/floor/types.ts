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
  at: XY;
  /** The direction someone walks out, in radians. 0 is to the right, a quarter turn is down. */
  angle: number;
  /** How wide the opening in the wall is. */
  width: number;
  name: string | null;
  needsStairs: boolean | null;
};

/** `angle` is the direction of the wall the door is in, with the hallway on its right. */
export type FloorDoor = { at: XY; angle: number; width: number };

export type Floor = {
  straight: Straight;
  halfWidth: number;
  /** null: the floor fades out 14 to 20 units from the nearest hallway. */
  outline: XY[] | null;
  hallways: { from: string; to: string; a: XY; b: XY }[];
  walls: Wall[];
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

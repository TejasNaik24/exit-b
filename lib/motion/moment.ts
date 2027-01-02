import type { Blockage, Line } from "../floor/types";

/**
 * Everything that moves on the floor, at one point in time. The scene draws exactly this and remembers nothing.
 * So skipping means showing the last moment, and scrolling back means showing an earlier one.
 * Shares go from 0 to 1.
 */
export type Moment = {
  /** The lines and dots of the reading, drawn on the map. */
  drawn: number;
  /** The dot where you stand. */
  you: number;
  /** 0: the map is part of the photo. 1: it came off, and the photo around it is gone. */
  lift: number;
  /** 0: everything is where it is in the photo. 1: flat, and the camera is at the building. */
  straight: number;
  /** 0: seen from straight above. 1: seen the way the person wants. */
  tilt: number;
  walls: number;
  /** How far the wave has run through the hallways, in floor units. */
  wave: number;
  /** How bright the wave is. */
  glow: number;
  /** What is lit of the lines to the exits. `from` and `to` are shares of their length. A line can have two pieces. `back`: someone walks it the other way. */
  ways: { line: Line; from: number; to: number; back?: boolean }[];
  blockages: { blockage: Blockage; amount: number }[];
  /** How far each exit is closed, by ID. */
  closed: Record<string, number>;
  /** How far each exit is no way out for this person, by ID. Then it doesn't have that color anymore. */
  unusable: Record<string, number>;
  /** How much light comes in through each exit, by ID. What's missing to 1 comes from nowhere special. */
  light: Record<string, number>;
};

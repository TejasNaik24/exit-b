import type { Plan } from "../motion/ways";
import { firstWall, spotAt } from "./doors";
import { type Box, cut, distance, mix } from "./geometry";
import type { Floor, FloorDoor, Wall, XY } from "./types";

// Which number belongs into which room. A door goes to the gap in the printed wall that's close to where Gemini saw it,
// and sometimes that's the gap of the room next door. A wrong number is worse than none, so every room gets at most one,
// and where it isn't clear, it gets none.

// Floor units.
const IN = 1.6; // This far behind its door, you stand in the room.
const ASIDE = 2; // The door could also belong to a room that begins this close to it.
const TOO_CLOSE = 0.6; // Here you'd stand in the wall between two rooms.
const SAME = 5;
const FURTHEST = 24;
const SHALLOWEST = 5; // Anything less deep is a corner of the hallway, and no room.
const MIDDLE = 0.9;
const ALONG_FRONT = [0.1, 0.3, 0.5, 0.7, 0.9];

/** `door` is its place in the floor's list. `at` is the middle of its room. */
export type RoomNumber = { door: number; at: XY; corners: XY[] };

type Room = { middle: XY; corners: XY[] };

/** A room's number as it lies on the floor. `at` is its middle, and `height` the size of its font. */
export type FloorNumber = { text: string; at: XY; height: number; width: number };

const TALLEST = 2.4;
const DIGIT = 0.58; // How wide a digit is, for a font of height 1. Hardly any is wider.
const HIGH = 0.72; // And how high.
const SIDES = 0.72; // The share of its room a number may take, across and from front to back.
const FRONT = 0.55;

/** Every number, big and in the middle of what you can see of its room. `behindTop` is the floor that the top of a wall covers. */
export function numbersOn({ sign, floor }: Pick<Plan, "sign" | "floor">, behindTop: (wall: XY) => XY): FloorNumber[] {
  const labels = sign.doors.map(({ label }) => label);
  return roomNumbers(labels, floor).map(({ door, corners }) => {
    const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
    const [left, right, back, front] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const text = labels[door]!;
    const [first, last] = [behindTop({ x: left, y: back }), behindTop({ x: right, y: front })];
    const [across, deep] = [inSight(left, right, first.x, last.x), inSight(back, front, first.y, last.y)];
    const height = Math.min(TALLEST, (SIDES * (right - left)) / (DIGIT * text.length), FRONT * deep.size);
    return { text, at: { x: across.middle, y: deep.middle }, height, width: DIGIT * text.length * height };
  });
}

/** The line around a number, for signs that would rather not cover it. */
export function edgeOf({ at, width, height }: FloorNumber): XY[] {
  const [x, y] = [width / 2, (HIGH * height) / 2];
  return [[-x, -y], [x, -y], [x, y], [-x, y], [-x, -y]].map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }));
}

/** What the walls at both ends of a room leave to see. At least half of it, or the number gets too small. */
function inSight(from: number, to: number, first: number, last: number) {
  const half = (from + to) / 2;
  const [start, end] = [Math.min(half, Math.max(from, first)), Math.max(half, Math.min(to, last))];
  return { middle: (start + end) / 2, size: end - start };
}

export function roomNumbers(labels: (string | null)[], { doors, walls, seen, hallways }: Floor): RoomNumber[] {
  if (!doors.some(({ isPrinted }) => isPrinted)) return []; // Without printed walls there are no rooms.
  const rooms: Room[] = [];
  const seenHallways = hallways.map(({ from, to }, i) => ({ from, to, a: seen.hallways[i][0], b: seen.hallways[i][1] }));
  /** Seen close to the middle of a hallway, a door can be on either side of it. */
  const hasSide = (i: number) => seenHallways.length === 0 || spotAt(seen.doors[i], seenHallways).away >= MIDDLE;
  /** The room you get into this far beside a door, as its place in `rooms`. Nothing if there's no closed one. */
  const roomsAt = ({ at, angle }: FloorDoor, aside: number): number[] => {
    const room = roomBehind({ x: at.x + aside * Math.cos(angle), y: at.y + aside * Math.sin(angle) }, angle, walls);
    if (!room || hallways.some((hallway) => leadsThrough(hallway, room))) return [];
    const known = rooms.findIndex(({ middle }) => isSame(middle, room.middle, walls));
    return [known >= 0 ? known : rooms.push(room) - 1];
  };

  let open = doors.map((door, i) => {
    const aside = (seen.doors[i].x - door.at.x) * Math.cos(door.angle) + (seen.doors[i].y - door.at.y) * Math.sin(door.angle);
    /** Behind the door, and behind the place where Gemini saw it. */
    const behind = new Set([...roomsAt(door, 0), ...roomsAt(door, aside)]);
    return { door: i, label: hasSide(i) ? labels[i] : null, behind, possible: new Set([...behind, ...roomsAt(door, -ASIDE), ...roomsAt(door, ASIDE)]) };
  });

  const numbers: RoomNumber[] = [];
  for (;;) {
    // First the doors with only one possible room. Every room they take leaves fewer for the others.
    // If that settles nothing more, a door gets the room behind it, unless another one could stand there too.
    const next =
      open.find(({ possible }) => possible.size === 1) ??
      open.find((door) => door.behind.size === 1 && open.every((other) => other === door || other.behind.isDisjointFrom(door.behind)));
    if (!next) return numbers;
    const [room] = next.possible.size === 1 ? next.possible : next.behind;
    const rivals = open.filter(({ possible }) => possible.size === 1 && possible.has(room));
    if (next.label && rivals.every(({ label }) => label === next.label)) numbers.push({ door: next.door, at: rooms[room].middle, corners: rooms[room].corners });
    open = open.filter((door) => door !== next && !rivals.includes(door));
    for (const { behind, possible } of open) for (const left of [behind, possible]) left.delete(room);
  }
}

/** Seen from another door, a room can have another middle. But no wall stands between them. */
const isSame = (a: XY, b: XY, walls: Wall[]) => distance(a, b) < SAME && !firstWall(a, Math.atan2(b.y - a.y, b.x - a.x), walls, distance(a, b), 0);

/** Then it's no room, but the end of this hallway. */
function leadsThrough(hallway: Wall, { corners: [start, end, , back] }: Room) {
  const box: Box = { at: start, angle: Math.atan2(end.y - start.y, end.x - start.x), from: 0, to: distance(start, end), left: distance(start, back), right: 0 };
  return distance(hallway.a, hallway.b) - cut(hallway, box).reduce((sum, { a, b }) => sum + distance(a, b), 0) > 0.5;
}

/** The closed room behind a place in a wall. `angle` is the wall's direction, with the hallway on its right. */
function roomBehind(at: XY, angle: number, walls: Wall[]): Room | null {
  const into = angle - Math.PI / 2;
  const ahead = ({ x, y }: XY, direction: number, far: number): XY => ({ x: x + far * Math.cos(direction), y: y + far * Math.sin(direction) });
  const inside = ahead(at, into, IN);
  if ([angle, angle + Math.PI].some((way) => firstWall(inside, way, walls, TOO_CLOSE, 0))) return null;
  const [end, start] = [angle, angle + Math.PI].map((way) => firstWall(inside, way, walls, FURTHEST));
  if (!start || !end) return null;
  // A room is closed in front too, except for the door. Or it's only the end of the hallway.
  const front = ALONG_FRONT.filter((share) => firstWall(mix(start, end, share), into + Math.PI, walls, IN + 1, 0));
  const back = firstWall(mix(start, end, 0.5), into, walls, FURTHEST);
  if (front.length < 2 || !back) return null;
  // The door stands in the front wall, so the room begins there.
  const depth = IN + distance(mix(start, end, 0.5), back);
  if (depth < SHALLOWEST) return null;
  const corners = [[start, 0], [end, 0], [end, depth], [start, depth]] as const;
  return { middle: ahead(mix(start, end, 0.5), into, depth / 2 - IN), corners: corners.map(([side, far]) => ahead(side, into, far - IN)) };
}

import type { NodeKind, Point, Sign } from "../sign/schema";
import { findRoute, leadsOut } from "../sign/route";
import { center } from "./center";
import { crossing, opening, placeDoors, pointAt, spotAt, type Spot } from "./doors";
import { doorwaysOn, type Doorway } from "./doorway";
import { boxAlong, distance, fromLine, mix, type Hallway } from "./geometry";
import { move, straighten, toPixels } from "./straighten";
import { tidy } from "./tidy";
import type { Floor, FloorExit, Picture, Size, Wall, XY } from "./types";
import { cutAll, wallsAlong, wallsBetween } from "./walls";
import { closestOn, wayThrough } from "./way";

// Floor units.
const USUAL_HALF_WIDTH = 1.5;
const LINE_NEEDS = { least: 0.45, share: 0.45 }; // Free on each side of the middle. In narrow hallways, the line is thinner too.
const WAY_IN = 0.7; // Free on each side of the way from a room to the hallway.
const PAST_WALLS = 2; // The plate reaches this far past everything on it.
const PAST_BUILDING = 0.8; // Less where its edge follows the outer walls.
const EXIT_WALL = { before: 3.5, behind: 3 }; // An exit's wall is this close to Gemini's point, or there is none.
const STAIRWELL = 16; // From its door to the stairs, nobody walks further than this.
const CUT_CORNER = 4; // Gemini's way can turn this far before the door, and cut the corner behind it.
const BESIDE = 5; // A room's door is never further than this from the middle of its hallway.
const SHOULDER = 0.5; // Nobody walks closer than this past the end of a wall.
const JAMB = 0.15; // Between a door and the wall beside it.
const ASIDE = 0.8; // Less than this is no corner, only a line that isn't quite straight.
const OUTER_WALL = 1.5; // This close to the edge of the building, a wall is the outer one.

/** Places a hallway leads to. They have a door, and people see their name. */
const PLACES: ReadonlySet<NodeKind> = new Set(["exit", "stairs", "elevator", "refuge"]);

/** Turns a reading into a floor. `picture` is what our own code found in the photo. Every sign works without it. */
export function buildFloor(sign: Sign, photo: Size, picture: Picture | null): Floor {
  const straight = picture?.straight ?? straighten(sign.mapCorners, photo);
  const onFloor = (point: Point) => move(straight.toFloor, toPixels(point, photo));

  const seenPlaces = new Map(sign.nodes.map(({ id, point }) => [id, onFloor(point)]));
  const pairs = sign.edges.map(({ from, to }): Pair => [from, to]);
  const straightened = tidy(seenPlaces, pairs);
  const seenDoors = sign.doors.map(({ point }) => onFloor(point));
  const closed = new Set(sign.nodes.filter(({ kind }) => PLACES.has(kind)).map(({ id }) => id));
  const needStairs = sign.nodes.filter(({ kind, needsStairs }) => kind === "stairs" || (kind === "exit" && needsStairs)).map(({ id }) => id);
  const stairwells = new Map(needStairs.flatMap((id): [string, Stairwell][] => {
    const found = picture?.walls && stairwellOf(wayTo(id, pairs, closed), straightened, picture.walls, seenDoors);
    return found ? [[id, found]] : [];
  }));
  const middle = (pair: Pair) => {
    const through = [...stairwells.values()].find(({ hallway }) => hallway.every((end) => pair.includes(end)));
    return through ? mix(through.doorway.from, through.doorway.to, 0.5) : null;
  };
  const places = picture?.walls ? center(straightened, pairs, picture.walls, picture.halfWidth ?? USUAL_HALF_WIDTH, middle) : straightened;
  const between = (all: Map<string, XY>) => sign.edges.map(({ from, to }): Hallway => ({ from, to, a: all.get(from)!, b: all.get(to)! }));
  const seen = between(seenPlaces);
  const hallways = between(places);

  /** A hallway's end can move to meet the next one. The doors along it don't. */
  const inPlace = (spot: Spot, door: XY): Spot => {
    const hallway = hallways[spot.hallway];
    const length = distance(hallway.a, hallway.b);
    return { ...spot, share: length === 0 ? spot.share : Math.min(1, Math.max(0, fromLine(door, hallway).along / length)) };
  };
  const spots = hallways.length === 0 ? [] : sign.doors.map(({ edge }, i): Spot => {
    const isOwn = ({ from, to }: Hallway) => edge !== null && edge.includes(from) && edge.includes(to);
    const spot = spotAt(seenDoors[i], seen, seen.some(isOwn) ? isOwn : undefined);
    if (spot.past === 0) return inPlace(spot, seenDoors[i]);
    // Past the end of its hallway, it may be beside the next one.
    const end = seen[spot.hallway][spot.past > 0 ? "to" : "from"];
    const next = spotAt(seenDoors[i], seen, ({ from, to }) => from === end || to === end);
    return next.past === 0 ? inPlace(next, seenDoors[i]) : spot;
  });
  const halfWidth = picture?.halfWidth ?? halfWidthFromDoors(spots) ?? USUAL_HALF_WIDTH;

  const walls = picture?.walls
    ? [...picture.walls, ...wallsBetween(hallways, picture.walls, halfWidth)]
    : wallsAlong(hallways, halfWidth, closed);
  const doors = hallways.length === 0
    ? seenDoors.map((at) => ({ at, angle: 0, width: 1, isPrinted: false }))
    : placeDoors(spots, hallways, walls, halfWidth);
  const exits = sign.nodes
    .filter(({ kind }) => PLACES.has(kind))
    .map((node): FloorExit => {
      const { id, kind, label: name, needsStairs } = node;
      const [end, stairwell] = [places.get(id)!, stairwells.get(id)];
      const closedWalls = needStairs.includes(id) ? picture?.outline ?? null : null;
      const door = stairwell
        ? stairsDoor(end, stairwell, places.get(stairwell.before)!)
        : exitDoor(end, hallways.find(({ from, to }) => from === id || to === id), walls, halfWidth, closedWalls);
      return { id, kind, ...door, name, needsStairs, isWayOut: leadsOut(sign, node) };
    });
  const turns = exits.filter(({ corners }) => corners.length > 0).flatMap(({ id, corners, place }): Wall[] => {
    const hallway = hallways.find(({ from, to }) => from === id || to === id)!;
    const way = [hallway.from === id ? hallway.b : hallway.a, ...corners, place];
    return way.slice(1).map((b, i) => ({ a: way[i], b }));
  });

  const { start, entry } = whereYouStand(sign, photo, straight.toFloor, seen, hallways, halfWidth, exits);
  const clear = Math.max(LINE_NEEDS.least, LINE_NEEDS.share * halfWidth);
  return {
    straight,
    halfWidth,
    hasRooms: Boolean(picture?.walls),
    outline: picture?.outline ? grow(picture.outline, PAST_BUILDING) : sheetAround(straight, [...walls.flatMap(({ a, b }) => [a, b]), ...[...doors, ...exits].map(({ at }) => at), ...(start ? [start] : [])]),
    hallways,
    walls: cutAll(walls, [
      ...(picture?.walls ? [...hallways.filter(({ from, to }) => !exits.some(({ id, corners }) => corners.length > 0 && (id === from || id === to))), ...turns].map((way) => boxAlong(way, clear)) : []),
      ...doors.map(({ at, angle, width }) => opening(at, angle - Math.PI / 2, width)),
      ...exits.map(({ at, angle, width }) => opening(at, angle, width)),
      ...(start && entry && start !== entry ? [boxAlong({ a: start, b: entry }, WAY_IN)] : []),
    ]),
    doors,
    exits,
    start,
    entry,
    seen: {
      hallways: seen.map(({ a, b }) => [a, b]),
      doors: seenDoors,
      exits: exits.map(({ id }) => seenPlaces.get(id)!),
      start: sign.youAreHere && onFloor(sign.youAreHere),
    },
  };
}

/** The map's own rectangle, grown where something reaches past it. */
function sheetAround({ width, depth }: Floor["straight"], places: XY[]): XY[] {
  const [xs, ys] = [places.map(({ x }) => x), places.map(({ y }) => y)];
  const [left, top] = [Math.min(0, ...xs.map((x) => x - PAST_WALLS)), Math.min(0, ...ys.map((y) => y - PAST_WALLS))];
  const [right, bottom] = [Math.max(width, ...xs.map((x) => x + PAST_WALLS)), Math.max(depth, ...ys.map((y) => y + PAST_WALLS))];
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

/** The same shape, with every side moved out. */
function grow(shape: XY[], by: number): XY[] {
  const area = shape.reduce((sum, p, i) => sum + p.x * shape[(i + 1) % shape.length].y - shape[(i + 1) % shape.length].x * p.y, 0);
  const out = by * Math.sign(area);
  return shape.map((corner, i) => {
    const [before, after] = [shape.at(i - 1)!, shape[(i + 1) % shape.length]];
    const [p, q] = [Math.atan2(corner.y - before.y, corner.x - before.x), Math.atan2(after.y - corner.y, after.x - corner.x)];
    // Where the two moved sides meet. At a very sharp corner that's far away, so there it stays closer.
    const long = 1 / Math.max(0.5, 1 + Math.cos(q - p));
    return { x: corner.x + out * long * (Math.sin(p) + Math.sin(q)), y: corner.y - out * long * (Math.cos(p) + Math.cos(q)) };
  });
}

/** Half the hallway's width, from how far the doors are from its middle. null if they don't agree. */
function halfWidthFromDoors(spots: Spot[]): number | null {
  const away = spots.filter(({ past }) => past === 0).map(({ right }) => Math.abs(right)).sort((p, q) => p - q);
  if (away.length < 5) return null;
  const middle = away[Math.floor(away.length / 2)];
  const agree = away.filter((value) => Math.abs(value - middle) <= 0.35 * middle).length / away.length;
  return agree >= 0.55 && middle >= 0.4 && middle <= 5 ? middle : null;
}

type Pair = [from: string, to: string];
type Door = Pick<FloorExit, "at" | "place" | "corners" | "angle" | "width">;
type Stairwell = {
  doorway: Doorway;
  /** The one that leads through the door. */
  hallway: Pair;
  /** Where the last hallway to the stairs begins. */
  before: string;
  /** The door is on this last hallway, or Gemini cut the corner behind it. So the way there isn't drawn yet. */
  isOpen: boolean;
};

/** The hallways someone takes to a place, the last one first, back to where more than one leads there. */
function wayTo(id: string, pairs: Pair[], ends: ReadonlySet<string>): Pair[] {
  const way: Pair[] = [];
  let [here, came] = [id, ""];
  while (way.length < pairs.length) {
    const before = pairs.filter((pair) => pair.includes(here)).map(([p, q]) => (p === here ? q : p)).filter((other) => other !== came);
    if (before.length === 0 || (way.length > 0 && (before.length > 1 || ends.has(before[0])))) break;
    way.push([before[0], here]);
    [came, here] = [here, before[0]];
  }
  return way;
}

/** Finds the last door before the stairs. `rooms` are the doors of the reading, and nobody passes those behind it. */
function stairwellOf(way: Pair[], places: ReadonlyMap<string, XY>, walls: Wall[], rooms: XY[]): Stairwell | null {
  let walked = 0;
  let inFront: Stairwell | null = null;
  for (const [i, hallway] of way.entries()) {
    const [a, b] = hallway.map((end) => places.get(end)!);
    const length = distance(a, b);
    if (length === 0) continue;
    const [direction, longer] = [Math.atan2(b.y - a.y, b.x - a.x), i === 0 ? EXIT_WALL.behind : CUT_CORNER];
    const hits = walls.flatMap((wall) => crossing(a, direction, longerBy(SHOULDER, wall))).filter((along) => along > 0);
    const beside = rooms.map((door) => fromLine(door, { a, b })).filter(({ along, right }) => along < length && Math.abs(right) < BESIDE);
    const doorways = doorwaysOn({ a, b: mix(a, b, 1 + longer / length) }, walls).filter(({ along }) => {
      const behind = beside.filter((door) => door.along > along + 1).length;
      return along > length + walked - STAIRWELL && behind < 2 && hits.every((hit) => hit > along - 0.3);
    });
    const found = (doorway: Doorway | undefined, isOpen: boolean) => doorway && { doorway, hallway, before: way[0][0], isOpen };
    const past = doorways.filter(({ along }) => along > length);
    // Gemini's point can be right in front of the door. Or its way turns too early, and cuts the corner behind the door.
    if (i === 0) inFront = found(past[0], true) ?? null;
    const cut = i === 1 ? past.find((doorway) => fromLine(places.get(way[0][1])!, axisOf(doorway)).along > 1) : undefined;
    const last = found(cut, true) ?? found(doorways.filter(({ along }) => along <= length).at(-1), i === 0);
    if (last) return last;
    walked += length;
    if (walked > STAIRWELL) break;
  }
  return inFront;
}

function longerBy(by: number, { a, b }: Wall): Wall {
  const share = by / Math.max(by, distance(a, b));
  return { a: mix(a, b, -share), b: mix(a, b, 1 + share) };
}

/** From the middle of a doorway straight through it. */
function axisOf({ from, to }: Doorway): Wall {
  const [at, width] = [mix(from, to, 0.5), distance(from, to)]; // The gap runs from left to right for someone walking out.
  return { a: at, b: { x: at.x + (to.y - from.y) / width, y: at.y - (to.x - from.x) / width } };
}

/** The door to a stairwell, and the way through it: straight on until it's level with the stairs, and then to them. */
function stairsDoor(stairs: XY, { doorway, isOpen }: Stairwell, before: XY): Door {
  const axis = axisOf(doorway);
  const at = axis.a;
  const angle = Math.atan2(axis.b.y - at.y, axis.b.x - at.x);
  const ahead = (far: number): XY => ({ x: at.x + Math.cos(angle) * far, y: at.y + Math.sin(angle) * far });
  const [start, end] = [fromLine(before, axis), fromLine(stairs, axis)];
  const width = distance(doorway.from, doorway.to) - 2 * JAMB;
  if (!isOpen) return { at, place: stairs, corners: [], angle, width };
  // Gemini's point is in the doorway or in front of it, so the way ends there.
  if (end.along < 1) return { at, place: at, corners: [], angle, width };
  const corners = [...(Math.abs(start.right) > ASIDE ? [ahead(start.along)] : []), ...(Math.abs(end.right) > ASIDE ? [ahead(end.along)] : [])];
  return { at, place: stairs, corners, angle, width };
}

/**
 * The door at the end of a hallway. Gemini's point can be a little in front of the wall, or behind it.
 * Nobody takes the stairs through the outer wall, so for stairs the building's `outline` stays closed.
 */
function exitDoor(place: XY, hallway: Hallway | undefined, walls: Wall[], halfWidth: number, outline: XY[] | null): Door {
  const width = Math.min(1.6 * halfWidth, 3);
  if (!hallway) return { at: place, place, corners: [], angle: 0, width };
  const other = distance(hallway.a, place) > distance(hallway.b, place) ? hallway.a : hallway.b;
  const length = distance(other, place);
  const angle = Math.atan2(place.y - other.y, place.x - other.x);
  const ahead = (far: number): XY => ({ x: other.x + Math.cos(angle) * far, y: other.y + Math.sin(angle) * far });
  const isOuter = (p: XY) => outline !== null && outline.some((a, i) => toWall(p, { a, b: outline[(i + 1) % outline.length] }) < OUTER_WALL);
  const inWalls = walls
    .flatMap((wall) => crossing(other, angle, wall))
    .filter((along) => along > 0.3 && along >= length - EXIT_WALL.before && along <= length + EXIT_WALL.behind && !isOuter(ahead(along)))
    .sort((p, q) => Math.abs(p - length) - Math.abs(q - length));
  const at = ahead(inWalls[0] ?? length);
  return { at, place: at, corners: [], angle, width };
}

function toWall(p: XY, wall: Wall) {
  const { along, right } = fromLine(p, wall);
  return Math.hypot(right, Math.max(0, -along, along - distance(wall.a, wall.b)));
}

/** In the middle of the hallway, because the dot is often printed beside it. Or on the dot, if you first have to get to the hallway. */
function whereYouStand(sign: Sign, photo: Size, toFloor: number[], seen: Hallway[], hallways: Hallway[], halfWidth: number, exits: FloorExit[]): Pick<Floor, "start" | "entry"> {
  if (!sign.youAreHere) return { start: null, entry: null };
  const dot = move(toFloor, toPixels(sign.youAreHere, photo));
  if (hallways.length === 0) return { start: dot, entry: dot };
  // The route knows best which hallway you are in. Without a way out, the closest one will do.
  const route = findRoute(sign, photo);
  const spot = spotAt(route ? move(toFloor, route.points[0]) : dot, seen);
  const isOff = route ? route.offHallway !== null : spot.away > 2 * halfWidth;
  const straightOn = pointAt({ ...spot, past: 0, right: 0 }, hallways);
  const way = wayThrough(hallways[spot.hallway], exits);
  const entry = way.length > 2 ? closestOn(way, straightOn).at : straightOn;
  return { start: isOff ? dot : entry, entry };
}

import type { NodeKind, Point, Sign } from "../sign/schema";
import { findRoute, leadsOut } from "../sign/route";
import { center } from "./center";
import { crossing, opening, placeDoors, pointAt, spotAt, type Spot } from "./doors";
import { boxAlong, distance, type Hallway } from "./geometry";
import { move, straighten, toPixels } from "./straighten";
import { tidy } from "./tidy";
import type { Floor, FloorExit, Picture, Size, Wall, XY } from "./types";
import { cutAll, wallsAlong, wallsBetween } from "./walls";

// Floor units.
const USUAL_HALF_WIDTH = 1.5;
const LINE_NEEDS = { least: 0.45, share: 0.45 }; // Free on each side of the middle. In narrow hallways, the line is thinner too.
const WAY_IN = 0.7; // Free on each side of the way from a room to the hallway.
const PAST_WALLS = 2; // The plate reaches this far past everything on it.
const PAST_BUILDING = 0.8; // Less where its edge follows the outer walls.
const EXIT_WALL = { before: 3.5, behind: 3 }; // An exit's wall is this close to Gemini's point, or there is none.

/** Places a hallway leads to. They have a door, and people see their name. */
const PLACES: ReadonlySet<NodeKind> = new Set(["exit", "stairs", "elevator", "refuge"]);

/** Turns a reading into a floor. `picture` is what our own code found in the photo. Every sign works without it. */
export function buildFloor(sign: Sign, photo: Size, picture: Picture | null): Floor {
  const straight = picture?.straight ?? straighten(sign.mapCorners, photo);
  const onFloor = (point: Point) => move(straight.toFloor, toPixels(point, photo));

  const seenPlaces = new Map(sign.nodes.map(({ id, point }) => [id, onFloor(point)]));
  const pairs = sign.edges.map(({ from, to }): [string, string] => [from, to]);
  const straightened = tidy(seenPlaces, pairs);
  const places = picture?.walls ? center(straightened, pairs, picture.walls, picture.halfWidth ?? USUAL_HALF_WIDTH) : straightened;
  const between = (all: Map<string, XY>) => sign.edges.map(({ from, to }): Hallway => ({ from, to, a: all.get(from)!, b: all.get(to)! }));
  const seen = between(seenPlaces);
  const hallways = between(places);

  const seenDoors = sign.doors.map(({ point }) => onFloor(point));
  const spots = hallways.length === 0 ? [] : sign.doors.map(({ edge }, i): Spot => {
    const isOwn = ({ from, to }: Hallway) => edge !== null && edge.includes(from) && edge.includes(to);
    const spot = spotAt(seenDoors[i], seen, seen.some(isOwn) ? isOwn : undefined);
    if (spot.past === 0) return spot;
    // Past the end of its hallway, it may be beside the next one.
    const end = seen[spot.hallway][spot.past > 0 ? "to" : "from"];
    const next = spotAt(seenDoors[i], seen, ({ from, to }) => from === end || to === end);
    return next.past === 0 ? next : spot;
  });
  const halfWidth = picture?.halfWidth ?? halfWidthFromDoors(spots) ?? USUAL_HALF_WIDTH;

  const closed = new Set(sign.nodes.filter(({ kind }) => PLACES.has(kind)).map(({ id }) => id));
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
      const door = exitDoor(places.get(id)!, hallways.find(({ from, to }) => from === id || to === id), walls, halfWidth);
      return { id, kind, ...door, name, needsStairs, isWayOut: leadsOut(sign, node) };
    });

  const { start, entry } = whereYouStand(sign, photo, straight.toFloor, seen, hallways, halfWidth);
  const clear = Math.max(LINE_NEEDS.least, LINE_NEEDS.share * halfWidth);
  return {
    straight,
    halfWidth,
    outline: picture?.outline ? grow(picture.outline, PAST_BUILDING) : sheetAround(straight, [...walls.flatMap(({ a, b }) => [a, b]), ...[...doors, ...exits].map(({ at }) => at), ...(start ? [start] : [])]),
    hallways,
    walls: cutAll(walls, [
      ...(picture?.walls ? hallways.map((hallway) => boxAlong(hallway, clear)) : []),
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

/** The door at the end of a hallway. Gemini's point can be a little in front of the wall, or behind it. */
function exitDoor(place: XY, hallway: Hallway | undefined, walls: Wall[], halfWidth: number): Pick<FloorExit, "at" | "angle" | "width"> {
  const width = Math.min(1.6 * halfWidth, 3);
  if (!hallway) return { at: place, angle: 0, width };
  const other = distance(hallway.a, place) > distance(hallway.b, place) ? hallway.a : hallway.b;
  const length = distance(other, place);
  const angle = Math.atan2(place.y - other.y, place.x - other.x);
  const inWalls = walls
    .flatMap((wall) => crossing(other, angle, wall))
    .filter((along) => along > 0.3 && along >= length - EXIT_WALL.before && along <= length + EXIT_WALL.behind)
    .sort((p, q) => Math.abs(p - length) - Math.abs(q - length));
  const along = inWalls[0] ?? length;
  return { at: { x: other.x + Math.cos(angle) * along, y: other.y + Math.sin(angle) * along }, angle, width };
}

/** In the middle of the hallway, because the dot is often printed beside it. Or on the dot, if you first have to get to the hallway. */
function whereYouStand(sign: Sign, photo: Size, toFloor: number[], seen: Hallway[], hallways: Hallway[], halfWidth: number): Pick<Floor, "start" | "entry"> {
  if (!sign.youAreHere) return { start: null, entry: null };
  const dot = move(toFloor, toPixels(sign.youAreHere, photo));
  if (hallways.length === 0) return { start: dot, entry: dot };
  // The route knows best which hallway you are in. Without a way out, the closest one will do.
  const route = findRoute(sign, photo);
  const spot = spotAt(route ? move(toFloor, route.points[0]) : dot, seen);
  const isOff = route ? route.offHallway !== null : spot.away > 2 * halfWidth;
  const entry = pointAt({ ...spot, past: 0, right: 0 }, hallways);
  return { start: isOff ? dot : entry, entry };
}

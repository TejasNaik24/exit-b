import { firstWall } from "./doors";
import { distance } from "./geometry";
import type { Floor, Wall, XY } from "./types";
import { closestOn, lengthOf, partOf, wayThrough } from "./way";

// The floor of the hallways, for designs that give it its own color. It goes from wall to wall, and ends at every door.

const EVERY = 0.5; // Floor units from one rib to the next.
const WIDEST = 1.6; // In half hallways. A wall further away belongs to something else.
const LOBBY = { short: 7, wide: 3, deep: 5 }; // A short one that just ends, at elevators for example, often ends in a bigger place.
const BESIDE_DOOR = 1; // The gap in the wall can be wider than its door.
const AT_DOOR = 0.5;

/** One straight piece, as its left and right edge, one rib after another. */
export type Hall = [XY, XY][];

export function hallsOf(floor: Pick<Floor, "hallways" | "walls" | "doors" | "exits" | "halfWidth">): Hall[] {
  const { hallways, walls, doors, exits, halfWidth } = floor;
  const closed = [
    ...walls,
    ...doors.map(({ at, angle, width }) => shut(at, angle, width)),
    ...exits.map(({ at, angle, width }) => shut(at, angle + Math.PI / 2, width)),
  ];
  const far = (p: XY, direction: number, widest = WIDEST) => {
    const wall = firstWall(p, direction, closed, widest * halfWidth, 0);
    return wall && distance(p, wall);
  };
  const count = (id: string) => hallways.filter(({ from, to }) => from === id || to === id).length;

  return waysOf(floor).flatMap(({ from, to, way }) => way.slice(1).flatMap((b, i): Hall[] => {
    const a = way[i];
    const length = distance(a, b);
    if (length < EVERY / 2) return [];
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    // It also fills the corner where the next one begins.
    const [goesBack, goesOn] = [i > 0 || count(from) > 1, i < way.length - 2 || count(to) > 1];
    const isLobby = goesBack !== goesOn && length < LOBBY.short * halfWidth;
    const start = -(far(a, angle + Math.PI, isLobby && !goesBack ? LOBBY.deep : WIDEST) ?? (goesBack ? halfWidth : 0));
    const end = length + (far(b, angle, isLobby && !goesOn ? LOBBY.deep : WIDEST) ?? (goesOn ? halfWidth : 0));
    const ribs = Math.max(1, Math.ceil((end - start) / EVERY));
    const middles = Array.from({ length: ribs + 1 }, (_, rib) => ahead(a, angle, start + ((end - start) * rib) / ribs));
    const [left, right] = [-1, 1].map((side) => even(middles.map((p) => far(p, angle + (side * Math.PI) / 2, isLobby ? LOBBY.wide : WIDEST) ?? halfWidth)));
    return [middles.map((p, rib) => [ahead(p, angle - Math.PI / 2, left[rib]), ahead(p, angle + Math.PI / 2, right[rib])])];
  }));
}

/** The hallways as someone walks them, without what's behind a door to the stairs. */
function waysOf({ hallways, exits }: Pick<Floor, "hallways" | "exits">) {
  const ways = hallways.map((hallway) => ({ from: hallway.from, to: hallway.to, way: wayThrough(hallway, exits) }));
  for (const { id, at, place } of exits) {
    if (distance(at, place) < 0.01 || !ways.some(({ way }) => closestOn(way, at).away < AT_DOOR)) continue;
    const behind = [id];
    for (const end of behind) {
      for (const each of ways.filter(({ from, to, way }) => way.length > 0 && (from === end || to === end))) {
        const { along, away } = closestOn(each.way, at);
        if (away < AT_DOOR) each.way = each.from === end ? partOf(each.way, along, lengthOf(each.way)) : partOf(each.way, 0, along);
        else {
          behind.push(each.from === end ? each.to : each.from);
          each.way = [];
        }
      }
    }
  }
  return ways;
}

/** A wall where a door is. `angle` is the wall's direction. */
const shut = (at: XY, angle: number, width: number): Wall => ({ a: ahead(at, angle, -width / 2 - BESIDE_DOOR), b: ahead(at, angle, width / 2 + BESIDE_DOOR) });

const ahead = ({ x, y }: XY, direction: number, by: number): XY => ({ x: x + Math.cos(direction) * by, y: y + Math.sin(direction) * by });

/** Without notches where a printed wall has a small gap. It only gets narrower, so nothing gets behind a wall. */
function even(widths: number[]) {
  const last = widths.length - 1;
  // Its two ends can lie right on a wall, and there's nothing to measure there.
  const known = widths.map((_, i) => widths[last < 2 ? i : Math.min(last - 1, Math.max(1, i))]);
  return known.map((width, i) => {
    const near = known.slice(Math.max(0, i - 2), i + 3).sort((p, q) => p - q);
    return Math.min(width, near[Math.floor(near.length / 2)]);
  });
}

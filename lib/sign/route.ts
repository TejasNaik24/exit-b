import type { NodeKind, Point, Sign } from "./schema";

// Plain geometry and graph search. Nothing here calls Gemini, and nothing invents a way out:
// if the sign doesn't show a usable one, the answer is null.

/** Stands for the person in `blockedEdges` and `nodeIds`. The @ keeps it apart from Gemini's IDs. */
export const START_ID = "@you-are-here";

export type RouteOptions = {
  /** Hallways that can't be used, as pairs of neighbouring IDs from `nodeIds` or the sign. */
  blockedEdges?: [string, string][];
  noStairs?: boolean;
  /** Find our own way instead of following the routes drawn on the sign. */
  ignorePrinted?: boolean;
};

type Sides = { left: number; right: number };

export type Step = {
  /**
   * out is from a room to the hallway. Someone in an open area gets a direction instead.
   * keep-left and keep-right are for forks, where more than one way is roughly straight ahead.
   */
  turn: "out" | "straight" | "left" | "right" | "around" | "keep-left" | "keep-right" | "arrive";
  /** null when the doors on this stretch can't be counted reliably. */
  doors: Sides | null;
  /** Side hallways walked past. */
  hallways: Sides;
  /** Exit doors walked past, so nobody takes a blocked one by mistake. */
  exits: Sides;
  /** The part of the route's `points` this step covers, as first and last position. null for the way to the hallway. */
  stretch: [number, number] | null;
  /** The doors behind `doors`, as positions in `sign.doors`. Empty when they can't be counted. */
  passed: PassedDoor[];
  text: string;
};

type PassedDoor = { door: number; side: "left" | "right" };

export type Route = {
  source: "printed" | "computed";
  /** The label of the printed route, if it follows one. */
  label: string | null;
  /** Always begins with START_ID. */
  nodeIds: string[];
  /** Pixels in the photo, one for each of `nodeIds`. */
  points: { x: number; y: number }[];
  /** Where the person is, in pixels, if they first have to get to the hallway. `points` begins in the hallway. */
  offHallway: { x: number; y: number } | null;
  destination: { id: string; kind: NodeKind; label: string | null };
  steps: Step[];
  text: string;
};

type XY = { x: number; y: number };
type SignNode = Sign["nodes"][number];
type Hallway = { a: string; b: string };
/** `hallways` has more than one entry when the door could belong to any of them. */
type PlacedDoor = { at: XY; hallways: Hallway[]; isFar: boolean };
type Leg = { from: string; to: string; hallway: Hallway };

// Shares of the photo's diagonal.
const SAME_PLACE = 0.015; // Points closer than this are the same place, given how precisely Gemini points.
const SAME_LINE = 0.01; // Hallways side by side that are further apart than this are two. On sign 02 there's only a wall between them.
const CENTRE_LINE = 0.005; // A door closer than this to the middle of the hallway has no clear side.
const SHORT_BRANCH = 0.05; // A branch to an exit shorter than this looks like a door, not a hallway.
const FAR_DOOR = 0.05; // A door further than this from its hallway was probably misread.
const OFF_HALLWAY = 0.02; // Further than this from every hallway, the person first has to get to one.
const FAR_PERSON = 0.15; // Further than this from every hallway, the person's own hallway is missing.

// Exits, stairs, elevators and refuges are places a hallway leads to, not places in the hallway.
const IN_HALLWAY: ReadonlySet<NodeKind> = new Set(["junction", "corner", "deadend"]);

// A drawn route may be this many times as long as the shortest way out. Some signs draw one past two exits to a third.
const LONGEST_PRINTED = 1.5;

const STRAIGHT_DEGREES = 30;
const AROUND_DEGREES = 150;
const SAME_WAY_DEGREES = 15; // Two hallways leaving a junction closer together than this are one, read twice.

const minus = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: XY, q: XY) => p.x * q.x + p.y * q.y;
/** Positive when q points to the right of p, because y grows downwards in a photo. */
const cross = (p: XY, q: XY) => p.x * q.y - p.y * q.x;
const distance = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y);

function project(p: XY, a: XY, b: XY) {
  const ab = minus(b, a);
  const lengthSquared = dot(ab, ab);
  const t = lengthSquared === 0 ? 0 : dot(minus(p, a), ab) / lengthSquared;
  const clamped = Math.min(1, Math.max(0, t));
  const point = { x: a.x + ab.x * clamped, y: a.y + ab.y * clamped };
  return { point, distance: distance(p, point), beside: t >= 0 && t <= 1 };
}

/** Degrees to turn from one heading to another. Positive is right. */
const degreesBetween = (from: XY, to: XY) => (Math.atan2(cross(from, to), dot(from, to)) * 180) / Math.PI;

const joins = ({ a, b }: Hallway, p: string, q: string) => (a === p && b === q) || (a === q && b === p);

/** An exit, or stairs that a printed route ends at. Other stairs may lead anywhere. */
export function leadsOut({ printedRoutes }: Sign, { id, kind }: SignNode): boolean {
  return kind === "exit" || (kind === "stairs" && printedRoutes.some(({ nodeIds }) => nodeIds[nodeIds.length - 1] === id));
}

export function findRoute(
  sign: Sign,
  size: { width: number; height: number },
  { blockedEdges = [], noStairs = false, ignorePrinted = false }: RouteOptions = {},
): Route | null {
  if (!sign.isEvacuationMap || !sign.youAreHere || sign.edges.length === 0) return null;

  // 0-1000 is scaled separately for width and height, so distances and angles only make sense in pixels.
  const toPixels = ([y, x]: Point): XY => ({ x: (x / 1000) * size.width, y: (y / 1000) * size.height });
  const diagonal = Math.hypot(size.width, size.height);
  const samePlace = SAME_PLACE * diagonal;
  const sameLine = SAME_LINE * diagonal;

  const nodes = new Map<string, SignNode>(sign.nodes.map((node) => [node.id, node]));
  const position = new Map<string, XY>(sign.nodes.map((node) => [node.id, toPixels(node.point)]));
  const isInHallway = (id: string) => IN_HALLWAY.has(nodes.get(id)!.kind);
  const between = (p: string, q: string) => distance(position.get(p)!, position.get(q)!);

  // Gemini may list one long hallway as well as the parts of it: J0-J2 next to J0-J1 and J1-J2.
  // Splitting the long one keeps it from being a way around a block, or an extra side hallway.
  const isListed = (p: string, q: string) => sign.edges.some(({ from, to }) => joins({ a: from, b: to }, p, q));
  function split(from: string, to: string): string[] {
    const along = sign.nodes
      .filter(({ id }) => id !== from && id !== to && isInHallway(id))
      .map(({ id }) => ({ id, ...project(position.get(id)!, position.get(from)!, position.get(to)!) }))
      .map((node) => ({ ...node, walked: distance(node.point, position.get(from)!) }))
      .filter(({ distance: away, walked }) => {
        return away <= sameLine && walked > samePlace && between(from, to) - walked > samePlace;
      });
    const onIt = [from, to, ...along.map(({ id }) => id)];
    const parts = along
      .filter(({ id }) => onIt.some((other) => isListed(id, other)))
      .sort((p, q) => p.walked - q.walked)
      .map(({ id }) => id);
    return [from, ...parts, to];
  }
  const splits = sign.edges.map(({ from, to }) => split(from, to));
  const partsOf = (p: string, q: string): string[] | null => {
    const ids = splits.find((parts) => joins({ a: parts[0], b: parts[parts.length - 1] }, p, q));
    if (!ids) return null;
    return ids[0] === p ? ids : [...ids].reverse();
  };

  const hallways: Hallway[] = [];
  const findHallway = (p: string, q: string) => hallways.find((hallway) => joins(hallway, p, q));
  for (const ids of splits) {
    for (let i = 1; i < ids.length; i++) {
      if (!findHallway(ids[i - 1], ids[i])) hallways.push({ a: ids[i - 1], b: ids[i] });
    }
  }

  // Gemini may also read one junction as two nodes side by side. Those share a group.
  const group = new Map<string, string>(sign.nodes.map(({ id }) => [id, id]));
  for (const { a, b } of hallways) {
    if (!isInHallway(a) || !isInHallway(b) || between(a, b) > samePlace) continue;
    const [keep, replace] = [group.get(a)!, group.get(b)!];
    for (const [id, name] of group) if (name === replace) group.set(id, keep);
  }
  /** Where a node really is, for working out turns: halfway between the two if it was read twice. */
  const centre = (id: string): XY => {
    const members = sign.nodes.filter((node) => group.get(node.id) === group.get(id)).map((node) => position.get(node.id)!);
    const sum = members.reduce((p, q) => ({ x: p.x + q.x, y: p.y + q.y }));
    return { x: sum.x / members.length, y: sum.y / members.length };
  };
  const isSameHallway = (p: Hallway, q: Hallway) => {
    if (p === q) return true;
    const [a, b] = [group.get(p.a)!, group.get(p.b)!];
    return a !== b && joins({ a, b }, group.get(q.a)!, group.get(q.b)!);
  };

  /** One runs along the other, as when a long hallway is listed as well as a part of it. */
  const overlaps = (p: Hallway, q: Hallway) => {
    const direction = ({ a, b }: Hallway) => minus(position.get(b)!, position.get(a)!);
    const angle = Math.abs(degreesBetween(direction(p), direction(q)));
    const liesOn = (part: Hallway, whole: Hallway) =>
      between(part.a, part.b) > samePlace &&
      [part.a, part.b].every((id) => {
        return project(position.get(id)!, position.get(whole.a)!, position.get(whole.b)!).distance <= sameLine;
      });
    return isSameHallway(p, q) || (Math.min(angle, 180 - angle) < SAME_WAY_DEGREES && (liesOn(p, q) || liesOn(q, p)));
  };

  const measure = (p: XY) =>
    hallways
      .map((hallway) => ({ hallway, ...project(p, position.get(hallway.a)!, position.get(hallway.b)!) }))
      .sort((one, other) => one.distance - other.distance);

  // Where the person stands: at a node, or part of the way along a hallway. Junctions come first,
  // because the way to an exit starts there. At any node they can leave by every hallway it has.
  const person = toPixels(sign.youAreHere);
  const nearest = measure(person)[0];
  if (nearest.distance > FAR_PERSON * diagonal) return null;
  const offHallway = nearest.distance > OFF_HALLWAY * diagonal ? person : null;
  // If the reading doesn't say, a marker that far off is most likely in a room.
  const isInRoom = offHallway !== null && sign.insideRoom !== false;
  const startNode =
    [nearest.hallway.a, nearest.hallway.b]
      .map((id) => ({ id, away: distance(nearest.point, position.get(id)!) }))
      .filter(({ away }) => away <= samePlace)
      .sort((p, q) => Number(isInHallway(q.id)) - Number(isInHallway(p.id)) || p.away - q.away)[0]?.id ?? null;
  // More than one if the hallway was read twice.
  const startHallways = startNode
    ? []
    : measure(nearest.point)
        .filter(({ hallway, distance: away }) => away <= samePlace && overlaps(hallway, nearest.hallway))
        .map(({ hallway }) => hallway);
  const startHallwayTo = (id: string) => startHallways.find(({ a, b }) => a === id || b === id);
  position.set(START_ID, startNode ? position.get(startNode)! : nearest.point);
  const realId = (id: string) => (id === START_ID && startNode ? startNode : id);

  const needsNoStairs = (node: SignNode) => node.kind === "exit" && node.needsStairs === false;
  const canEnter = (id: string): boolean => {
    const node = nodes.get(id)!;
    if (node.kind === "elevator") return false;
    if (!noStairs) return true;
    return node.kind !== "stairs" && (node.kind !== "exit" || needsNoStairs(node));
  };

  const isWayOut = (id: string): boolean => {
    const node = nodes.get(id)!;
    return noStairs ? node.kind === "refuge" || needsNoStairs(node) : leadsOut(sign, node);
  };

  // Blocks. One that matches nothing is a mistake by the caller, and must not pass silently.
  const blocked = new Set<Hallway>();
  const blockedSides = new Set<string>();
  let isStartNodeBlocked = false;
  for (const [p, q] of blockedEdges) {
    const [from, to] = [realId(p), realId(q)];
    const side = from === START_ID ? to : to === START_ID ? from : null;
    const parts = findHallway(from, to) ? [from, to] : partsOf(from, to);
    if (from === to && from === startNode && isWayOut(from)) isStartNodeBlocked = true;
    else if (side && startHallwayTo(side)) blockedSides.add(side);
    else if (parts) {
      for (let i = 1; i < parts.length; i++) {
        const hallway = findHallway(parts[i - 1], parts[i])!;
        for (const other of hallways) if (overlaps(hallway, other)) blocked.add(other);
      }
    } else throw new Error(`Can't block "${p}" to "${q}": there is no hallway between them`);
  }

  const canWalk = (from: string, to: string): boolean => {
    // Already at an exit: it's one step away, unless it or every hallway around it is blocked.
    if (to === startNode) {
      const around = hallways.filter(({ a, b }) => a === to || b === to);
      return from === START_ID && isWayOut(to) && !isStartNodeBlocked && around.some((hallway) => !blocked.has(hallway));
    }
    if (from === START_ID && !startNode) {
      const hallway = startHallwayTo(to);
      const toward = (id: string) => minus(position.get(id)!, position.get(START_ID)!);
      // A blocked exit right here only blocks itself. Further away, it blocks that whole direction.
      const isBlockedSide = [...blockedSides].some((side) => {
        return side === to || (between(START_ID, side) > samePlace && dot(toward(side), toward(to)) > 0);
      });
      return hallway !== undefined && !blocked.has(hallway) && !isBlockedSide;
    }
    const hallway = findHallway(realId(from), to);
    if (!hallway || blocked.has(hallway)) return false;
    // Walking the whole of the person's own hallway means passing both sides of them.
    return blockedSides.size === 0 || !startHallways.includes(hallway);
  };

  /** Dijkstra from the person to the closest node that `isTarget`. The result begins with START_ID. */
  function walkToNearest(isTarget: (id: string) => boolean): string[] | null {
    const best = new Map<string, { length: number; path: string[] }>();
    const done = new Set<string>();
    best.set(START_ID, { length: 0, path: [START_ID] });
    for (;;) {
      let current: string | null = null;
      for (const [id, { length }] of best) {
        if (!done.has(id) && (current === null || length < best.get(current)!.length)) current = id;
      }
      if (current === null) return null;
      done.add(current);
      const { length, path } = best.get(current)!;
      if (current !== START_ID && isTarget(current)) return path;
      // An exit is where a walk ends, not something to walk through.
      if (path.length > 1 && nodes.get(current)!.kind === "exit") continue;
      for (const id of nodes.keys()) {
        if (done.has(id) || !canWalk(current, id) || !canEnter(id)) continue;
        const next = length + between(current, id);
        if (next < (best.get(id)?.length ?? Infinity)) best.set(id, { length: next, path: [...path, id] });
      }
    }
  }

  /** The way from the person along a printed route, or null if it can't be used from here. */
  function followPrinted(ids: string[]): string[] | null {
    if (!isWayOut(ids[ids.length - 1])) return null;

    // Join it at the next node ahead if they stand on it, at their own node, or at the closest one.
    let path: string[] | null = null;
    let joinAt = -1;
    if (startNode) joinAt = ids.lastIndexOf(startNode);
    if (joinAt >= 0) path = [START_ID];
    const isAtExit = startNode && nodes.get(startNode)!.kind === "exit" && canWalk(START_ID, startNode);
    if (startNode && joinAt >= 0 && (isAtExit || joinAt === ids.length - 1)) return canWalk(START_ID, startNode) ? [START_ID, startNode] : null;
    if (!startNode) {
      const onRoute = ids.findLastIndex((id, i) => {
        return i > 0 && startHallways.some((hallway) => joins(hallway, ids[i - 1], id));
      });
      if (onRoute > 0) {
        joinAt = onRoute;
        path = canWalk(START_ID, ids[onRoute]) && canEnter(ids[onRoute]) ? [START_ID, ids[onRoute]] : null;
        if (!path) return null;
      }
    }
    if (!path) {
      path = walkToNearest((id) => ids.includes(id));
      if (!path) return null;
      joinAt = ids.lastIndexOf(path[path.length - 1]);
    }

    // Only what is still ahead matters. A block or gap behind the person changes nothing.
    for (let i = joinAt + 1; i < ids.length; i++) {
      if (!canWalk(path[path.length - 1], ids[i]) || !canEnter(ids[i])) return null;
      // A drawn line can double back on itself. Nobody needs to walk that part.
      const visited = path.indexOf(ids[i]);
      if (visited >= 0) path.length = visited;
      path.push(ids[i]);
    }
    // A drawn line can run past an exit. The first one reached is the way out.
    const exitAt = path.findIndex((id, i) => i > 0 && nodes.get(id)!.kind === "exit");
    return exitAt > 0 ? path.slice(0, exitAt + 1) : path;
  }

  const shortest = walkToNearest(isWayOut);
  if (!shortest) return null;
  const lengthOf = (ids: string[]) => ids.slice(1).reduce((sum, id, i) => sum + between(ids[i], id), 0);

  let path = shortest;
  let printed: Sign["printedRoutes"][number] | null = null;
  for (const drawn of ignorePrinted ? [] : sign.printedRoutes) {
    const ids = drawn.nodeIds.flatMap((id, i) => {
      return i === 0 ? [id] : (partsOf(drawn.nodeIds[i - 1], id)?.slice(1) ?? [id]);
    });
    const followed = followPrinted(ids);
    if (followed && lengthOf(followed) <= LONGEST_PRINTED * lengthOf(shortest)) {
      path = followed;
      printed = drawn;
      break;
    }
  }
  const end = nodes.get(realId(path[path.length - 1]))!;

  // Two IDs in the same place are one stop, so a junction read twice doesn't add a turn.
  const stops: string[][] = [[path[0]]];
  for (let i = 1; i < path.length; i++) {
    const [from, to] = [path[i - 1], path[i]];
    const isJunctionReadTwice = group.get(realId(from)) === group.get(to);
    const isTiny = between(from, to) <= samePlace && i < path.length - 1;
    if (isJunctionReadTwice || isTiny) stops[stops.length - 1].push(to);
    else stops.push([to]);
  }
  const placeOf = (id: string) => (id === START_ID && !startNode ? position.get(id)! : centre(realId(id)));
  const hallwayOf = (from: string, to: string) =>
    from === START_ID && !startNode ? startHallwayTo(to)! : findHallway(realId(from), to)!;
  const insideStop = (ids: string[]) => ids.slice(1).map((id, i) => hallwayOf(ids[i], id));

  /** What leads away from a stop, apart from the way the person came and the way they are going. */
  function branchesAt(stop: string[], came: Hallway, going: Hallway, heading: XY, turn: number) {
    const here = new Set(stop.map((id) => group.get(realId(id))));
    const found = hallways.flatMap((hallway) => {
      const isHere = [hallway.a, hallway.b].map((id) => here.has(group.get(id)));
      if (isHere[0] === isHere[1] || isSameHallway(hallway, came) || isSameHallway(hallway, going)) return [];
      const [near, far] = isHere[0] ? [hallway.a, hallway.b] : [hallway.b, hallway.a];
      const { kind } = nodes.get(far)!;
      const isHallway = isInHallway(far) || between(near, far) > SHORT_BRANCH * diagonal;
      if (!isHallway && kind !== "exit") return [];
      return [{ isHallway, degrees: degreesBetween(heading, minus(placeOf(far), placeOf(near))) }];
    });
    const isSameWay = (p: number, q: number) => Math.abs(((p - q + 540) % 360) - 180) < SAME_WAY_DEGREES;
    const taken = [turn, 180];
    return found
      .sort((p, q) => Number(q.isHallway) - Number(p.isHallway))
      .filter(({ degrees }) => {
        const isNew = !taken.some((other) => isSameWay(degrees, other));
        if (isNew) taken.push(degrees);
        return isNew;
      });
  }

  const steps: Step[] = [];
  const walks: { legs: Leg[]; insideStops: Hallway[]; end: number }[] = []; // One for each step. `end` is a position in `path`.
  // Facing the sign, the top of the map is straight ahead. Once in the hallway, it's the way they walked to get there.
  const facing: XY = { x: 0, y: -1 };
  let heading = offHallway ? minus(placeOf(START_ID), offHallway) : facing;
  const turnToHallway = turnFor(degreesBetween(facing, heading));
  const isAlreadyThere = stops.length === 2 && between(START_ID, end.id) <= samePlace;
  for (let i = 1; i < stops.length && !isAlreadyThere; i++) {
    const from = stops[i - 1][stops[i - 1].length - 1];
    const to = stops[i][0];
    const leg: Leg = { from, to, hallway: hallwayOf(from, to) };
    const along = minus(placeOf(to), placeOf(from));
    const degrees = degreesBetween(heading, along);
    const isStraight = Math.abs(degrees) < STRAIGHT_DEGREES;
    const insideStops = [...insideStop(stops[i - 1]), ...insideStop(stops[i])];
    const lastWalk = walks[walks.length - 1];
    const branches = lastWalk
      ? branchesAt(stops[i - 1], lastWalk.legs[lastWalk.legs.length - 1].hallway, leg.hallway, heading, degrees)
      : [];
    const rivals = branches.filter((branch) => branch.isHallway && Math.abs(branch.degrees) < STRAIGHT_DEGREES);

    if (lastWalk && isStraight && rivals.length === 0) {
      const { hallways: passed, exits } = steps[steps.length - 1];
      for (const branch of branches) (branch.isHallway ? passed : exits)[branch.degrees > 0 ? "right" : "left"]++;
      lastWalk.legs.push(leg);
      lastWalk.insideStops.push(...insideStops);
      lastWalk.end = path.indexOf(to);
    } else {
      let turn: Step["turn"] = turnFor(degrees);
      if (isStraight) {
        if (rivals.length > 0 && rivals.every((rival) => rival.degrees < degrees)) turn = "keep-right";
        if (rivals.length > 0 && rivals.every((rival) => rival.degrees > degrees)) turn = "keep-left";
      }
      steps.push(plainStep(turn, null, ""));
      walks.push({ legs: [leg], insideStops, end: path.indexOf(to) });
    }
    heading = along;
  }

  // A door belongs to the hallway Gemini named if it really sits beside it. If not, it goes by
  // position, and may have more than one candidate near a corner.
  const doors: PlacedDoor[] = sign.doors.map((door) => {
    const at = toPixels(door.point);
    const byDistance = measure(at);
    const inReach = byDistance.filter((option) => option.distance <= byDistance[0].distance + samePlace);
    const namedHallway = door.edge && findHallway(...door.edge);
    const named = inReach.find((option) => option.hallway === namedHallway && option.beside);
    const isFar = (named ?? byDistance[0]).distance > FAR_DOOR * diagonal;
    return { at, hallways: (named ? [named] : inReach).map((option) => option.hallway), isFar };
  });

  // The door of the person's own room is most likely the closest one on their side of the hallway.
  const ownDoor =
    isInRoom &&
    doors
      .filter(({ at }) => dot(minus(at, position.get(START_ID)!), minus(offHallway, position.get(START_ID)!)) > 0)
      .sort((p, q) => distance(p.at, offHallway) - distance(q.at, offHallway))[0];

  function passDoor({ at, isFar }: PlacedDoor, { from, to }: Leg): PassedDoor["side"] | "no" | "unclear" {
    if (isFar) return "unclear";
    const start = position.get(from)!;
    const along = minus(position.get(to)!, start);
    const offset = minus(at, start);
    if (from === START_ID && dot(along, offset) <= 0) return "no"; // Behind the person.
    const toTheRight = cross(along, offset) / Math.hypot(along.x, along.y);
    if (!(Math.abs(toTheRight) >= CENTRE_LINE * diagonal)) return "unclear";
    return toTheRight > 0 ? "right" : "left";
  }

  /** Doors passed on one stretch, or null if any of them is in doubt. A wrong count is worse than none. */
  function findPassedDoors({ legs, insideStops }: (typeof walks)[number]): PassedDoor[] | null {
    if (sign.dropped.doors > 0) return null;
    const passed: PassedDoor[] = [];
    const { from, to } = legs[legs.length - 1];
    const wayOut = minus(position.get(to)!, position.get(from)!);
    for (const [index, door] of doors.entries()) {
      if (to === end.id && dot(wayOut, minus(door.at, position.get(to)!)) > 0) continue; // Behind the exit. Often that's its own door.
      const answers = new Set(
        door.hallways.map((hallway) => {
          const leg = legs.find((candidate) => candidate.hallway === hallway);
          if (leg) return passDoor(door, leg);
          return insideStops.includes(hallway) ? "unclear" : "no";
        }),
      );
      const [answer] = answers;
      if (answers.size > 1 || answer === "unclear") return null;
      if (answer === "no") continue;
      if (door === ownDoor) return null; // They may come out there, and not walk past it.
      passed.push({ door: index, side: answer });
    }
    return passed;
  }

  const last = path.length - 1;
  steps.forEach((step, i) => {
    const passed = findPassedDoors(walks[i]);
    const on = (side: PassedDoor["side"]) => passed!.filter((door) => door.side === side).length;
    step.doors = passed && { left: on("left"), right: on("right") };
    step.passed = passed ?? [];
    // Where a junction was read twice, the tiny bit between its two nodes belongs to the next step.
    step.stretch = [i === 0 ? 0 : walks[i - 1].end, i === steps.length - 1 ? last : walks[i].end];
    step.text = [turnText(step.turn, i === 0 && !offHallway), passText(step)].filter(Boolean).join(" ");
  });
  if (isInRoom) steps.unshift(plainStep("out", null, "Go out to the hallway."));
  else if (offHallway) steps.unshift(plainStep(turnToHallway, null, toHallwayText(turnToHallway)));
  steps.push(plainStep("arrive", [last, last], arriveText(end)));

  return {
    source: printed ? "printed" : "computed",
    label: printed?.label ?? null,
    nodeIds: path,
    points: path.map((id) => position.get(id)!),
    offHallway,
    destination: { id: end.id, kind: end.kind, label: end.label },
    steps,
    text: steps.map((step) => step.text).join(" "),
  };
}

function plainStep(turn: Step["turn"], stretch: Step["stretch"], text: string): Step {
  const none = () => ({ left: 0, right: 0 });
  return { turn, doors: null, hallways: none(), exits: none(), stretch, passed: [], text };
}

type PlainTurn = "straight" | "left" | "right" | "around";

function turnFor(degrees: number): PlainTurn {
  if (Math.abs(degrees) < STRAIGHT_DEGREES) return "straight";
  if (Math.abs(degrees) > AROUND_DEGREES) return "around";
  return degrees > 0 ? "right" : "left";
}

function toHallwayText(turn: PlainTurn): string {
  if (turn === "around") return "Turn around and go to the hallway.";
  return `Go ${turn === "straight" ? "straight ahead" : turn} to the hallway.`;
}

function turnText(turn: Step["turn"], isFirst: boolean): string {
  // Later on, it always leads into another hallway. Nobody turns around in the one they just walked through.
  if (turn === "around") return isFirst ? "Turn around." : "Turn around. Take the hallway next to this one.";
  if (turn === "straight") return "Go straight ahead.";
  if (turn === "keep-left") return "Keep left.";
  if (turn === "keep-right") return "Keep right.";
  return `${isFirst ? "Go" : "Turn"} ${turn}.`;
}

function passText({ doors, hallways, exits }: Step): string {
  const parts = [
    ...sides(doors ?? { left: 0, right: 0 }, "door"),
    ...sides(hallways, "side hallway"),
    ...sides(exits, "exit"),
  ];
  if (parts.length === 0) return "";
  const last = parts.pop()!;
  return `Pass ${parts.length > 0 ? `${parts.join(", ")} and ${last}` : last}.`;
}

function sides(count: Sides, thing: string): string[] {
  return (["left", "right"] as const)
    .filter((side) => count[side] > 0)
    .map((side) => `${count[side]} ${thing}${count[side] === 1 ? "" : "s"} on your ${side}`);
}

function arriveText({ kind, label, needsStairs }: SignNode): string {
  const name = label ? `, ${label}` : "";
  if (kind === "refuge") return `You're at the refuge area${name}. Wait there for help.`;
  if (kind === "stairs") return `You're at the stairs${name}.`;
  return `You're at the exit${name}.${needsStairs ? " Take the stairs." : ""}`;
}

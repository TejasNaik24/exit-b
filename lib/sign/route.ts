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

export type Step = {
  turn: "straight" | "left" | "right" | "around" | "arrive";
  /** null when the doors on this stretch can't be counted reliably. */
  doors: { left: number; right: number } | null;
  hallways: { left: number; right: number };
  text: string;
};

export type Route = {
  source: "printed" | "computed";
  /** The label of the printed route, if it follows one. */
  label: string | null;
  /** Always begins with START_ID. */
  nodeIds: string[];
  /** Pixels in the photo, one for each of `nodeIds`. */
  points: { x: number; y: number }[];
  destination: { id: string; kind: NodeKind; label: string | null };
  steps: Step[];
  text: string;
};

type XY = { x: number; y: number };
type SignNode = Sign["nodes"][number];
type Hallway = { a: string; b: string };
type PlacedDoor = { hallway: Hallway; at: XY };

// Shares of the photo's diagonal.
const AT_NODE = 0.015; // Closer than this to a node counts as standing at it.
const CENTRE_LINE = 0.005; // A door closer than this to the middle of the hallway has no clear side.

const STRAIGHT_DEGREES = 30;
const AROUND_DEGREES = 150;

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

const joins = ({ a, b }: Hallway, p: string, q: string) => (a === p && b === q) || (a === q && b === p);

export function findRoute(
  sign: Sign,
  size: { width: number; height: number },
  { blockedEdges = [], noStairs = false, ignorePrinted = false }: RouteOptions = {},
): Route | null {
  if (!sign.isEvacuationMap || !sign.youAreHere || sign.edges.length === 0) return null;

  // 0-1000 is scaled separately for width and height, so distances and angles only make sense in pixels.
  const toPixels = ([y, x]: Point): XY => ({ x: (x / 1000) * size.width, y: (y / 1000) * size.height });
  const diagonal = Math.hypot(size.width, size.height);

  const nodes = new Map<string, SignNode>(sign.nodes.map((node) => [node.id, node]));
  const position = new Map<string, XY>(sign.nodes.map((node) => [node.id, toPixels(node.point)]));
  const hallways: Hallway[] = [];
  for (const { from, to } of sign.edges) {
    // Gemini may list the same hallway in both directions.
    if (!hallways.some((hallway) => joins(hallway, from, to))) hallways.push({ a: from, b: to });
  }
  const findHallway = (p: string, q: string) => hallways.find((hallway) => joins(hallway, p, q));
  const nearestHallway = (p: XY) =>
    hallways
      .map((hallway) => ({ hallway, ...project(p, position.get(hallway.a)!, position.get(hallway.b)!) }))
      .reduce((best, next) => (next.distance < best.distance ? next : best));

  // Where the person stands: at a node, or part of the way along a hallway.
  const nearest = nearestHallway(toPixels(sign.youAreHere));
  const startNode =
    [nearest.hallway.a, nearest.hallway.b]
      .map((id) => ({ id, away: distance(nearest.point, position.get(id)!) }))
      .filter(({ away }) => away <= AT_NODE * diagonal)
      .sort((p, q) => p.away - q.away)[0]?.id ?? null;
  const startHallway = startNode ? null : nearest.hallway;
  position.set(START_ID, startNode ? position.get(startNode)! : nearest.point);
  const realId = (id: string) => (id === START_ID && startNode ? startNode : id);

  // Blocks. One that matches nothing is a mistake by the caller, and must not pass silently.
  const blocked = new Set<Hallway>();
  const blockedSides = new Set<string>();
  for (const [p, q] of blockedEdges) {
    const [from, to] = [realId(p), realId(q)];
    const hallway = findHallway(from, to);
    const side = from === START_ID ? to : to === START_ID ? from : null;
    if (hallway) blocked.add(hallway);
    else if (side && startHallway && (startHallway.a === side || startHallway.b === side)) blockedSides.add(side);
    else throw new Error(`Can't block "${p}" to "${q}": there is no hallway between them`);
  }

  const canWalk = (from: string, to: string): boolean => {
    if (from === START_ID && startHallway) {
      const isEnd = startHallway.a === to || startHallway.b === to;
      return isEnd && !blocked.has(startHallway) && !blockedSides.has(to);
    }
    const hallway = findHallway(realId(from), to);
    if (!hallway || blocked.has(hallway)) return false;
    // Walking the whole of the person's own hallway means passing both sides of them.
    return hallway !== startHallway || blockedSides.size === 0;
  };

  const needsNoStairs = (node: SignNode) => node.kind === "exit" && node.needsStairs === false;
  const canEnter = (id: string): boolean => {
    const node = nodes.get(id)!;
    if (node.kind === "elevator") return false;
    if (!noStairs) return true;
    return node.kind !== "stairs" && (node.kind !== "exit" || needsNoStairs(node));
  };

  const printedEnds = new Set(sign.printedRoutes.map(({ nodeIds }) => nodeIds[nodeIds.length - 1]));
  const isWayOut = (id: string): boolean => {
    const node = nodes.get(id)!;
    if (noStairs) return node.kind === "refuge" || needsNoStairs(node);
    return node.kind === "exit" || (node.kind === "stairs" && printedEnds.has(id));
  };

  /** Dijkstra from the person to the closest node that `isTarget`. The result begins with START_ID. */
  function walkToNearest(isTarget: (id: string) => boolean): string[] | null {
    const best = new Map<string, { length: number; path: string[] }>();
    const done = new Set<string>();
    best.set(startNode ?? START_ID, { length: 0, path: [START_ID] });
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
        const next = length + distance(position.get(current)!, position.get(id)!);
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
    if (startHallway) {
      const onRoute = ids.findLastIndex((id, i) => i > 0 && joins(startHallway, ids[i - 1], id));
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
      if (!canWalk(ids[i - 1], ids[i]) || !canEnter(ids[i])) return null;
      path.push(ids[i]);
    }
    return path;
  }

  let found: { path: string[]; printed: Sign["printedRoutes"][number] | null } | null = null;
  if (!ignorePrinted) {
    for (const printed of sign.printedRoutes) {
      const path = followPrinted(printed.nodeIds);
      if (path) {
        found = { path, printed };
        break;
      }
    }
  }
  if (!found) {
    const path = walkToNearest(isWayOut);
    if (!path) return null;
    found = { path, printed: null };
  }

  const { path, printed } = found;
  const end = nodes.get(realId(path[path.length - 1]))!;

  // A door belongs to the hallway Gemini named only if it really sits beside it.
  const doors: PlacedDoor[] = sign.doors.map((door) => {
    const at = toPixels(door.point);
    const closest = nearestHallway(at);
    const named = door.edge && findHallway(...door.edge);
    if (!named) return { hallway: closest.hallway, at };
    const toNamed = project(at, position.get(named.a)!, position.get(named.b)!);
    const isBesideNamed = toNamed.beside && toNamed.distance <= closest.distance + AT_NODE * diagonal;
    return { hallway: isBesideNamed ? named : closest.hallway, at };
  });

  /** Doors passed between two neighbouring points of the path, or null if any has no clear side. */
  function doorsBetween(from: string, to: string): { left: number; right: number } | null {
    if (sign.dropped.doors > 0) return null;
    const hallway = from === START_ID && startHallway ? startHallway : findHallway(realId(from), to);
    const start = position.get(from)!;
    const along = minus(position.get(to)!, start);
    const length = Math.hypot(along.x, along.y);
    const count = { left: 0, right: 0 };
    for (const door of doors) {
      const offset = minus(door.at, start);
      const isBehind = from === START_ID && dot(along, offset) <= 0;
      if (door.hallway !== hallway || isBehind) continue;
      const toTheRight = length === 0 ? 0 : cross(along, offset) / length;
      if (Math.abs(toTheRight) < CENTRE_LINE * diagonal) return null;
      count[toTheRight > 0 ? "right" : "left"]++;
    }
    return count;
  }

  /** Hallways that branch off a node the person walks straight past. */
  function hallwaysAt(id: string, cameFrom: string, goingTo: string, heading: XY) {
    const count = { left: 0, right: 0 };
    for (const { a, b } of hallways) {
      if (a !== id && b !== id) continue;
      const other = a === id ? b : a;
      const isOwnHallway =
        cameFrom === START_ID && startHallway ? joins(startHallway, id, other) : other === realId(cameFrom);
      if (isOwnHallway || other === goingTo) continue;
      if (!["junction", "corner", "deadend"].includes(nodes.get(other)!.kind)) continue;
      const side = cross(heading, minus(position.get(other)!, position.get(id)!));
      count[side > 0 ? "right" : "left"]++;
    }
    return count;
  }

  const steps: Step[] = [];
  let heading: XY = { x: 0, y: -1 }; // Facing the sign, so the top of the map is straight ahead.
  for (let i = 1; i < path.length; i++) {
    const [from, to] = [path[i - 1], path[i]];
    const along = minus(position.get(to)!, position.get(from)!);
    const hasLength = along.x !== 0 || along.y !== 0;
    const degrees = hasLength ? (Math.atan2(cross(heading, along), dot(heading, along)) * 180) / Math.PI : 0;
    const turn =
      Math.abs(degrees) < STRAIGHT_DEGREES ? "straight"
      : Math.abs(degrees) > AROUND_DEGREES ? "around"
      : degrees > 0 ? "right"
      : "left";
    const doorsHere = doorsBetween(from, to);
    const last = steps[steps.length - 1];
    if (last && turn === "straight") {
      const passed = hallwaysAt(from, path[i - 2], to, heading);
      last.hallways.left += passed.left;
      last.hallways.right += passed.right;
      last.doors = last.doors && doorsHere && {
        left: last.doors.left + doorsHere.left,
        right: last.doors.right + doorsHere.right,
      };
    } else {
      steps.push({ turn, doors: doorsHere, hallways: { left: 0, right: 0 }, text: "" });
    }
    if (hasLength) heading = along;
  }
  steps.forEach((step, i) => {
    step.text = [turnText(step.turn, i === 0), passText(step)].filter(Boolean).join(" ");
  });
  steps.push({ turn: "arrive", doors: null, hallways: { left: 0, right: 0 }, text: arriveText(end) });

  return {
    source: printed ? "printed" : "computed",
    label: printed?.label ?? null,
    nodeIds: path,
    points: path.map((id) => position.get(id)!),
    destination: { id: end.id, kind: end.kind, label: end.label },
    steps,
    text: steps.map((step) => step.text).join(" "),
  };
}

function turnText(turn: Step["turn"], isFirst: boolean): string {
  if (turn === "around") return "Turn around.";
  if (turn === "straight") return "Go straight ahead.";
  return `${isFirst ? "Go" : "Turn"} ${turn}.`;
}

function passText({ doors, hallways }: Step): string {
  const parts = [
    ...sides(doors ?? { left: 0, right: 0 }, "door"),
    ...sides(hallways, "side hallway"),
  ];
  if (parts.length === 0) return "";
  const last = parts.pop()!;
  return `Pass ${parts.length > 0 ? `${parts.join(", ")} and ${last}` : last}.`;
}

function sides(count: { left: number; right: number }, thing: string): string[] {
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

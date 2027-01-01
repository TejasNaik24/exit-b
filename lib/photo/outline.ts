import type { Size, XY } from "../floor/types";
import { distanceToLine, pointOn, seenFrom, type Bar, type Hallway } from "./geometry";
import { brightest, connect, darkest, type Layer } from "./pixels";

// The building's shape, filled from its walls and hallways. All sizes are pixels of the straightened map, 10 for
// each floor unit.

const CELL = 3; // The shape is found on a coarser grid, which is a lot faster and still exact enough.
const OPENINGS = [50, 80, 120, 180]; // Openings in the outer wall to close. Narrow ones first, so inner corners stay sharp.
const WALLS_INSIDE = 0.96; // With a smaller share of the walls inside, a wider opening let the outside in.
const THINNEST = 22; // A narrower part that sticks out is a stray line and not a room.
const STRAIGHT = 10; // Corners that are this close to a straight line go.
const DOORSTEP = 15; // The floor goes on past the end of a hallway. More than STRAIGHT, so that no exit is cut off.

/** Goes around the building, or null if a hallway or an exit would be left outside. */
export function findOutline(walls: Bar[], hallways: Hallway[], halfWidth: number, size: Size): XY[] | null {
  const shape = OPENINGS.reduce<XY[] | null>((found, opening) => found ?? outlineWith(walls, hallways, halfWidth, size, opening), null);
  const ends = hallways.flatMap(({ from, to }) => [from, to]);
  return shape && ends.every((end) => isInside(shape, end)) ? shape : null;
}

/** The outline when openings up to this width count as closed, or null if that leaves walls outside. */
function outlineWith(walls: Bar[], hallways: Hallway[], halfWidth: number, size: Size, opening: number): XY[] | null {
  const reach = Math.ceil(opening / 2 / CELL);
  const thin = Math.round(THINNEST / 2 / CELL);
  const margin = reach + thin + 2; // So that there's a way around the building everywhere.
  const grid = (): Layer => {
    const [width, height] = [size.width, size.height].map((side) => Math.ceil(side / CELL) + 2 * margin);
    return { width, height, values: new Float32Array(width * height) };
  };
  const draw = (layer: Layer, bar: Bar) =>
    fillBar(layer, { ...bar, x: bar.x / CELL + margin, y: bar.y / CELL + margin, length: bar.length / CELL, thickness: bar.thickness / CELL });

  const [solid, floor] = [grid(), grid()];
  for (const bar of walls) draw(solid, bar);
  for (const bar of hallways.map((hallway) => asBar(hallway, halfWidth))) for (const layer of [solid, floor]) draw(layer, bar);

  const outside = brightest(flood(brightest(solid, reach)), reach);
  const inside = darkest({ ...outside, values: outside.values.map((value) => 1 - value) }, thin);
  const filled = brightest(inside, thin);
  const isPart = (i: number) => filled.values[i] > 0 || floor.values[i] > 0;
  const hallwayIn = (part: number[]) => part.reduce((sum, i) => sum + floor.values[i], 0);
  const building = connect(filled.width, filled.height, isPart).reduce<number[]>((best, part) => (hallwayIn(part) > hallwayIn(best) ? part : best), []);

  const shape = grid();
  for (const i of building) shape.values[i] = 1;
  const edge = simplify(walkAround(shape)).map(({ x, y }) => ({ x: (x - margin) * CELL, y: (y - margin) * CELL }));
  return shareInside(walls, edge) >= WALLS_INSIDE ? edge : null;
}

/** The floor of a hallway, as wide as it is between its walls. */
function asBar({ from, to, length, angle }: Hallway, halfWidth: number): Bar {
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, length: length + 2 * DOORSTEP, thickness: 2 * halfWidth, angle, ink: [0, 0, 0] };
}

/** Sets every cell a bar covers to 1. */
function fillBar({ width, height, values }: Layer, bar: Bar) {
  const [halfLength, halfThickness] = [bar.length / 2, Math.max(1, bar.thickness) / 2].map((half) => half + 0.3);
  const reach = Math.hypot(halfLength, halfThickness);
  const [left, right] = [bar.x - reach, bar.x + reach].map((x) => Math.min(width - 1, Math.max(0, Math.floor(x))));
  const [top, bottom] = [bar.y - reach, bar.y + reach].map((y) => Math.min(height - 1, Math.max(0, Math.floor(y))));
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const { along, beside } = seenFrom(bar, { x: x + 0.5, y: y + 0.5 });
      if (Math.abs(along) <= halfLength && Math.abs(beside) <= halfThickness) values[y * width + x] = 1;
    }
  }
}

/** Where water would get to from the first corner, if the cells that aren't 0 were walls. */
function flood({ width, height, values }: Layer): Layer {
  const wet = new Float32Array(values.length);
  const edge = [0];
  wet[0] = 1;
  while (edge.length > 0) {
    const i = edge.pop()!;
    const x = i % width;
    for (const next of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (next < 0 || next >= values.length || wet[next] || values[next]) continue;
      wet[next] = 1;
      edge.push(next);
    }
  }
  return { width, height, values: wet };
}

/** The corners of a shape's outer edge, in order. Walks along the cells with the shape on the right. */
function walkAround({ width, height, values }: Layer): XY[] {
  const isShape = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && values[y * width + x] > 0;
  const first = values.findIndex((value) => value > 0);
  const start = { x: first % width, y: Math.floor(first / width) };
  const corners: XY[] = [start];
  let [at, [dx, dy]] = [start, [1, 0]];
  for (;;) {
    at = { x: at.x + dx, y: at.y + dy };
    if (at.x === start.x && at.y === start.y) return corners;
    // The two cells ahead, on both sides of the way.
    const [middleX, middleY] = [at.x + dx / 2, at.y + dy / 2];
    const isLeft = isShape(Math.floor(middleX + dy / 2), Math.floor(middleY - dx / 2));
    const isRight = isShape(Math.floor(middleX - dy / 2), Math.floor(middleY + dx / 2));
    if (!isLeft && isRight) continue;
    corners.push(at);
    [dx, dy] = isLeft ? [dy, -dx] : [-dy, dx];
  }
}

/** Drops the corners that hardly change the shape. */
function simplify(corners: XY[]): XY[] {
  const tolerance = STRAIGHT / CELL;
  const between = (points: XY[]): XY[] => {
    const [first, last] = [points[0], points[points.length - 1]];
    const distances = points.map((p) => distanceToLine(p, first, last));
    const furthest = distances.indexOf(Math.max(...distances));
    if (distances[furthest] <= tolerance) return [first];
    return [...between(points.slice(0, furthest + 1)), ...between(points.slice(furthest))];
  };
  const away = corners.map(({ x, y }) => Math.hypot(x - corners[0].x, y - corners[0].y));
  const opposite = away.indexOf(Math.max(...away));
  return [...between(corners.slice(0, opposite + 1)), ...between([...corners.slice(opposite), corners[0]])];
}

/** The share of the walls that lies inside a shape or on its edge. */
function shareInside(walls: Bar[], shape: XY[]): number {
  let [inside, all] = [0, 0];
  for (const wall of walls) {
    for (let along = -wall.length / 2; along <= wall.length / 2; along += 4, all++) {
      const place = pointOn(wall, along);
      if (isInside(shape, place) || distanceToShape(place, shape) <= STRAIGHT) inside++;
    }
  }
  return inside / all;
}

export const distanceToShape = (place: XY, shape: XY[]): number =>
  shape.reduce((least, corner, i) => Math.min(least, distanceToLine(place, corner, shape[(i + 1) % shape.length])), Infinity);

export function isInside(shape: XY[], { x, y }: XY): boolean {
  return shape.reduce((inside, p, i) => {
    const q = shape[(i + 1) % shape.length];
    return p.y > y !== q.y > y && x < p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x) ? !inside : inside;
  }, false);
}

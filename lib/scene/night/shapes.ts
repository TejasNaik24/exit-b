import { BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, DataUtils, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, RedFormat, Texture } from "three";
import type { Box } from "../../floor/building";
import type { FloorNumber } from "../../floor/rooms";
import type { Floor, Rect, XY } from "../../floor/types";
import { measureEdge } from "../edge";
import type { Letters } from "../letters";
import { ribbon, type Strip } from "../ribbon";

// The shapes of the night scene, as lists of numbers for the graphics chip.

type Lists = Record<string, [ArrayLike<number>, number]>;

export function geometryOf(lists: Lists, index?: ArrayLike<number>) {
  const geometry = new BufferGeometry();
  for (const [name, [values, size]] of Object.entries(lists)) geometry.setAttribute(name, new BufferAttribute(Float32Array.from(values), size));
  if (index) geometry.setIndex(new BufferAttribute(Uint32Array.from(index), 1));
  return geometry;
}

const TWO_TRIANGLES = [0, 2, 1, 1, 2, 3];

export const quad = ({ x, y, width, height }: Rect) =>
  geometryOf({ position: [[x, y, 0, x + width, y, 0, x, y + height, 0, x + width, y + height, 0], 3] }, TWO_TRIANGLES);

/** The same shape many times. */
export function manyOf(shape: BufferGeometry, lists: Lists) {
  const geometry = new InstancedBufferGeometry();
  geometry.index = shape.index;
  for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
  for (const [name, [values, size]] of Object.entries(lists)) {
    geometry.setAttribute(name, new InstancedBufferAttribute(Float32Array.from(values), size));
    geometry.instanceCount = values.length / size;
  }
  return geometry;
}

export const boxGeometry = (boxes: Box[]) =>
  manyOf(new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0), {
    wall: [boxes.flatMap(({ a, b }) => [a.x, a.y, b.x, b.y]), 4],
    rise: [boxes.flatMap(({ wide, from, to }) => [wide, from, to]), 3],
    tint: [boxes.map(({ kind }) => Number(kind === "frame")), 1],
  });

/** A thing made of boxes. `x` is along it, `y` up, `z` across. */
export type Part = { middle: [number, number, number]; size: [number, number, number]; isLamp?: boolean };
export const thingGeometry = (parts: Part[]) =>
  manyOf(new BoxGeometry(1, 1, 1), {
    middle: [parts.flatMap(({ middle }) => middle), 3],
    extent: [parts.flatMap(({ size }) => size), 3],
    lamp: [parts.map(({ isLamp }) => Number(isLamp ?? false)), 1],
  });

export function bandGeometry(strips: Strip[]) {
  const { tidy, tidySide, walked, edge, index } = ribbon(strips);
  const position = Array.from({ length: edge.length }, (_, i) => [tidy[i * 2], tidy[i * 2 + 1], 0]).flat();
  return geometryOf({ position: [position, 3], side: [tidySide, 2], walked: [walked, 1], edge: [edge, 1] }, index);
}

/** One flat picture for each number on the floor. */
export function numberGeometry(numbers: FloorNumber[], { boxes, sizes }: Letters) {
  const [position, inPicture, index]: number[][] = [[], [], []];
  numbers.forEach(({ at, height }, i) => {
    for (const [right, down] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      position.push(at.x + (right - 0.5) * sizes[i].width * height, at.y + (down - 0.5) * sizes[i].height * height, 0);
      inPicture.push(boxes[i].x + right * boxes[i].width, boxes[i].y + down * boxes[i].height);
    }
    index.push(...TWO_TRIANGLES.map((k) => i * 4 + k));
  });
  return geometryOf({ position: [position, 3], inPicture: [inPicture, 2] }, index);
}

export const signGeometry = (count: number) =>
  manyOf(geometryOf({ position: [[-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3] }, TWO_TRIANGLES), Object.fromEntries(
    ([["middle", 3], ["right", 3], ["up", 3], ["size", 2], ["words", 4], ["wordSize", 2], ["state", 2]] as const).map(([name, size]) => [name, [new Float32Array(count * size), size]]),
  ) as Lists);

export function pictureOf(source: TexImageSource) {
  const texture = new Texture(source as HTMLCanvasElement);
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const EDGE_COLUMNS = 256;

/** How far inside of the building every place is. */
export function edgeTexture({ outline }: Floor, region: Rect) {
  const rows = Math.round((EDGE_COLUMNS * region.height) / region.width);
  const texture = new DataTexture(Uint16Array.from(measureEdge(outline, region, EDGE_COLUMNS, rows), (value) => DataUtils.toHalfFloat(value)), EDGE_COLUMNS, rows, RedFormat, HalfFloatType);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function regionOf({ straight, outline, walls, exits, hallways }: Floor, margin: number): Rect {
  const points: XY[] = [
    { x: 0, y: 0 }, { x: straight.width, y: straight.depth }, ...outline,
    ...[...walls, ...hallways].flatMap(({ a, b }) => [a, b]), ...exits.flatMap(({ at, place }) => [at, place]),
  ];
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs) - margin, Math.min(...ys) - margin];
  return { x: left, y: top, width: Math.max(...xs) + margin - left, height: Math.max(...ys) + margin - top };
}

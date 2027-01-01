import type { Point, Sign } from "../sign/schema";
import type { Matrix, Size, Straight, XY, XYZ } from "./types";

// The focal length of a phone camera, as a share of the photo's longer side. It can't be worked out from
// four corners reliably: on 15 of 24 real readings the textbook formula gives nonsense.
const FOCAL_LENGTH = 0.75;
// The sides of a map meet at a right angle. If these corners don't, Gemini put them somewhere else.
const SQUARE_WITHIN_DEGREES = 4;
const SMALLEST_BOX = 0.02; // Share of the photo's longer side.

/** Gemini counts 0 to 1000 in both directions, and y comes first. */
export const toPixels = ([y, x]: Point, photo: Size): XY => ({ x: (x / 1000) * photo.width, y: (y / 1000) * photo.height });

export function move(m: Matrix, { x, y }: XY): XY {
  const w = m[6] * x + m[7] * y + m[8];
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
}

/** How the map was photographed, worked out from its four corners. */
export function straighten(corners: Sign["mapCorners"], photo: Size): Straight {
  const inPixels =
    corners && [corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft].map((corner) => toPixels(corner, photo));
  return (inPixels && fromCorners(inPixels, photo)) || fromBox(inPixels, photo);
}

/** Like `straighten`, but from corners in pixels, and null if they can't be the corners of a map. */
export function fromCorners(corners: XY[], photo: Size): Straight | null {
  const isConvex = corners.every((p, i) => {
    const [q, r] = [corners[(i + 1) % 4], corners[(i + 2) % 4]];
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 0;
  });
  if (!isConvex) return null;
  const { aspect, degrees } = trueShape(corners, photo);
  if (!(Math.abs(degrees - 90) <= SQUARE_WITHIN_DEGREES)) return null;
  return between(corners, aspect, true);
}

function fromBox(corners: XY[] | null, photo: Size): Straight {
  const [xs, ys] = [(corners ?? []).map(({ x }) => x), (corners ?? []).map(({ y }) => y)];
  let [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const smallest = SMALLEST_BOX * Math.max(photo.width, photo.height);
  if (!(right - left > smallest && bottom - top > smallest)) {
    [left, right, top, bottom] = [0, photo.width, 0, photo.height];
  }
  const box = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  return between(box, (right - left) / (bottom - top), false);
}

/** The real proportions of a rectangle from the picture of its corners, and the angle its sides would have. */
function trueShape(corners: XY[], photo: Size) {
  const focal = FOCAL_LENGTH * Math.max(photo.width, photo.height);
  const [topLeft, topRight, bottomRight, bottomLeft] = corners.map(
    ({ x, y }): XYZ => [x - photo.width / 2, y - photo.height / 2, 1],
  );
  const diagonal = cross(topLeft, bottomRight);
  const k2 = dot(diagonal, bottomLeft) / dot(cross(topRight, bottomRight), bottomLeft);
  const k3 = dot(diagonal, topRight) / dot(cross(bottomLeft, bottomRight), topRight);
  const side = (corner: XYZ, k: number): XYZ => [
    (k * corner[0] - topLeft[0]) / focal,
    (k * corner[1] - topLeft[1]) / focal,
    k * corner[2] - topLeft[2],
  ];
  const [across, down] = [side(topRight, k2), side(bottomLeft, k3)];
  const [width, depth] = [Math.hypot(...across), Math.hypot(...down)];
  return { aspect: width / depth, degrees: (Math.acos(dot(across, down) / (width * depth)) * 180) / Math.PI };
}

function between(corners: XY[], aspect: number, tilted: boolean): Straight {
  const [width, depth] = aspect > 1 ? [100, 100 / aspect] : [100 * aspect, 100];
  const [p, q, r, s] = corners;
  const [dx1, dy1, dx2, dy2] = [q.x - r.x, q.y - r.y, s.x - r.x, s.y - r.y];
  const [sx, sy] = [p.x - q.x + r.x - s.x, p.y - q.y + r.y - s.y];
  const size = dx1 * dy2 - dx2 * dy1;
  const [g, h] = [(sx * dy2 - dx2 * sy) / size, (dx1 * sy - sx * dy1) / size];
  const toPhoto = [
    (q.x - p.x + g * q.x) / width, (s.x - p.x + h * s.x) / depth, p.x,
    (q.y - p.y + g * q.y) / width, (s.y - p.y + h * s.y) / depth, p.y,
    g / width, h / depth, 1,
  ];
  return { toFloor: invert(toPhoto), toPhoto, width, depth, tilted };
}

/** The matrix that undoes `m`, scaled so that it ends in 1. */
function invert([a, b, c, d, e, f, g, h, i]: Matrix): Matrix {
  const inverse = [
    e * i - f * h, c * h - b * i, b * f - c * e,
    f * g - d * i, a * i - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d,
  ];
  return inverse.map((value) => value / inverse[8]);
}

const dot = (p: XYZ, q: XYZ) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p: XYZ, q: XYZ): XYZ => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];

/** Photo pixels to where they are while the photo still lies flat and unchanged, with the map about where the floor will be. */
export function layFlat({ toPhoto, width, depth }: Straight): Matrix {
  const corners = [[0, 0], [width, 0], [width, depth], [0, depth]].map(([x, y]) => move(toPhoto, { x, y }));
  const area = corners.reduce((sum, p, i) => {
    const q = corners[(i + 1) % 4];
    return sum + (p.x * q.y - q.x * p.y) / 2;
  }, 0);
  const scale = Math.sqrt((width * depth) / Math.abs(area));
  const middle = { x: corners.reduce((sum, { x }) => sum + x, 0) / 4, y: corners.reduce((sum, { y }) => sum + y, 0) / 4 };
  return [scale, 0, width / 2 - scale * middle.x, 0, scale, depth / 2 - scale * middle.y, 0, 0, 1];
}

/** Floor units to where that place is while the photo still lies flat. What Gemini saw starts there. */
export function toFlat(straight: Straight): Matrix {
  const [flat, toPhoto] = [layFlat(straight), straight.toPhoto];
  return flat.map((_, i) => {
    const [row, column] = [Math.floor(i / 3) * 3, i % 3];
    return flat[row] * toPhoto[column] + flat[row + 1] * toPhoto[column + 3] + flat[row + 2] * toPhoto[column + 6];
  });
}

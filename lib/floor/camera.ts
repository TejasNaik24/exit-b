import type { Camera, Floor, Rect, Size, View, XY, XYZ } from "./types";

// The angle over the height of the free space. So a phone and a computer see the same perspective.
const LENS = (30 * Math.PI) / 180;
export const MAX_ZOOM = 6;
const CLOSEST = 1; // Floor units. Nothing gets closer to the camera than this.

const dot = (p: XYZ, q: XYZ) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

/**
 * Shows all points as big as the free space allows. One formula, no searching.
 * With `home`, it never comes closer than it is there. So the building keeps its size while it turns.
 */
export function fitCamera(points: XYZ[], view: View, screen: Size, free: Rect, home?: View): Camera {
  const space = { ...free, width: Math.max(1, free.width), height: Math.max(1, free.height) };
  const axes = axesOf(view);
  const { middle, away } = frame(points, axes, space);
  const distance = Math.max(away, home ? frame(points, axesOf(home), space).away : 0);

  const closer = 1 - 1 / view.zoom;
  const focus: XYZ = [view.focus.x, 0, view.focus.y];
  const position = ([0, 1, 2] as const).map((i) => {
    const fitted = axes.right[i] * middle.x + axes.up[i] * middle.y + axes.back[i] * distance;
    return fitted + (focus[i] - fitted) * closer;
  }) as XYZ;
  return {
    position,
    ...axes,
    fov: 2 * Math.atan((Math.tan(LENS / 2) * screen.height) / space.height),
    offset: [screen.width / 2 - space.x - space.width / 2, screen.height / 2 - space.y - space.height / 2],
  };
}

function axesOf({ turn, tilt }: View): Pick<Camera, "right" | "up" | "back"> {
  const back: XYZ = [Math.sin(tilt) * Math.sin(turn), Math.cos(tilt), Math.sin(tilt) * Math.cos(turn)];
  const right: XYZ = [Math.cos(turn), 0, -Math.sin(turn)];
  const up: XYZ = [back[1] * right[2], back[2] * right[0] - back[0] * right[2], -back[1] * right[0]];
  return { right, up, back };
}

/** Where the camera has to be, so that the outermost points touch the edges of the free space. */
function frame(points: XYZ[], { right, up, back }: Pick<Camera, "right" | "up" | "back">, free: Rect) {
  const high = Math.tan(LENS / 2);
  const wide = (high * free.width) / free.height;
  const edge = { left: -Infinity, right: -Infinity, top: -Infinity, bottom: -Infinity };
  let nearest = -Infinity;
  for (const p of points) {
    const [x, y, near] = [dot(p, right), dot(p, up), dot(p, back)];
    edge.right = Math.max(edge.right, x + near * wide);
    edge.left = Math.max(edge.left, -x + near * wide);
    edge.top = Math.max(edge.top, y + near * high);
    edge.bottom = Math.max(edge.bottom, -y + near * high);
    nearest = Math.max(nearest, near);
  }
  return {
    middle: { x: (edge.right - edge.left) / 2, y: (edge.top - edge.bottom) / 2 },
    away: Math.max((edge.right + edge.left) / (2 * wide), (edge.top + edge.bottom) / (2 * high), nearest + CLOSEST),
  };
}

/** Where a photo is before it turns into a floor: as big as fits. It starts on a whole pixel, or the browser would move it there. */
export function photoBox(photo: Size, free: Rect): Rect {
  const [left, top] = [Math.ceil(free.x), Math.ceil(free.y)];
  const [wide, high] = [Math.floor(free.x + free.width) - left, Math.floor(free.y + free.height) - top];
  const scale = Math.min(wide / photo.width, high / photo.height);
  const [width, height] = [photo.width * scale, photo.height * scale];
  return { x: left + Math.floor((wide - width) / 2), y: top + Math.floor((high - height) / 2), width, height };
}

/**
 * On the way from one camera to another. Both have to look in the same direction.
 * It mixes where things are on the screen, not where the cameras are, so nothing speeds up or swings out.
 */
export function between(p: Camera, q: Camera, share: number, screen: Size): Camera {
  const mix = (a: number, b: number) => a + (b - a) * share;
  const seen = ({ position, right, up, back, fov, offset }: Camera) => {
    const size = screen.height / 2 / Math.tan(fov / 2) / dot(position, back);
    return { size, x: -offset[0] - dot(position, right) * size, y: -offset[1] + dot(position, up) * size };
  };
  const [from, to] = [seen(p), seen(q)];
  const tan = mix(Math.tan(p.fov / 2), Math.tan(q.fov / 2));
  const size = mix(from.size, to.size);
  const offset: [number, number] = [mix(p.offset[0], q.offset[0]), mix(p.offset[1], q.offset[1])];
  const along = {
    right: (-offset[0] - mix(from.x, to.x)) / size,
    up: (offset[1] + mix(from.y, to.y)) / size,
    back: screen.height / 2 / tan / size,
  };
  const position = ([0, 1, 2] as const).map((i) => q.right[i] * along.right + q.up[i] * along.up + q.back[i] * along.back) as XYZ;
  return { position, right: q.right, up: q.up, back: q.back, fov: 2 * Math.atan(tan), offset };
}

/** Where a point is on the screen. null if it's behind the camera. */
export function project({ position, right, up, back, fov, offset }: Camera, p: XYZ, screen: Size): XY | null {
  const from: XYZ = [p[0] - position[0], p[1] - position[1], p[2] - position[2]];
  const depth = -dot(from, back);
  if (depth < 1e-6) return null;
  const scale = screen.height / 2 / Math.tan(fov / 2) / depth;
  return { x: screen.width / 2 - offset[0] + dot(from, right) * scale, y: screen.height / 2 - offset[1] - dot(from, up) * scale };
}

/** The place on the floor under a pixel. null if there's only sky. */
export function floorAt({ position, right, up, back, fov, offset }: Camera, pixel: XY, screen: Size): XY | null {
  const scale = screen.height / 2 / Math.tan(fov / 2);
  const [x, y] = [(pixel.x + offset[0] - screen.width / 2) / scale, (screen.height / 2 - offset[1] - pixel.y) / scale];
  const ray = ([0, 1, 2] as const).map((i) => right[i] * x + up[i] * y - back[i]);
  if (ray[1] > -1e-6) return null;
  const length = -position[1] / ray[1];
  return { x: position[0] + ray[0] * length, y: position[2] + ray[2] * length };
}

/** The place on the floor that the top of a wall covers, for a wall that stands at `p`. */
export function behindTop({ position: [x, high, y] }: Camera, wallHeight: number, p: XY): XY {
  const further = high / (high - wallHeight);
  return { x: x + (p.x - x) * further, y: y + (p.y - y) * further };
}

/** Zooms in or out around a place on the floor, which stays where it is on the screen. */
export function zoomAt(view: View, factor: number, place: XY, { width, depth }: { width: number; depth: number }): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * factor));
  if (zoom === 1) return { ...view, zoom };
  const k = zoom / view.zoom;
  const along = (axis: "x" | "y", size: number) =>
    over((place[axis] * (1 - 1 / k) + (view.focus[axis] * (1 - 1 / view.zoom)) / k) / (1 - 1 / zoom), view.focus[axis], size);
  return { ...view, zoom, focus: { x: along("x", width), y: along("y", depth) } };
}

/** Moves the floor, so that one place gets to where the other one is now. Not while everything is on the screen. */
export function moveOver(view: View, from: XY, to: XY, { width, depth }: { width: number; depth: number }): View {
  if (view.zoom === 1) return view;
  const along = (axis: "x" | "y", size: number) => over(view.focus[axis] + (from[axis] - to[axis]) / (1 - 1 / view.zoom), view.focus[axis], size);
  return { ...view, focus: { x: along("x", width), y: along("y", depth) } };
}

/** The focus stays over the building, so zooming out always ends at seeing everything, without a jump. */
const over = (focus: number, now: number, size: number) => Math.min(Math.max(size, now), Math.max(Math.min(0, now), focus));

/** The view that shows just these points, but never more than everything. */
export function closeUp(points: XYZ[], all: XYZ[], view: View, screen: Size, free: Rect): View {
  const far = fitCamera(all, { ...view, zoom: 1 }, screen, free);
  const near = fitCamera(points, { ...view, zoom: 1 }, screen, free);
  const zoom = Math.min(MAX_ZOOM, far.position[1] / near.position[1]);
  if (zoom <= 1) return { ...view, zoom: 1 };
  // For a very small part, it stops further away.
  const back = (far.position[1] / zoom - near.position[1]) / near.back[1];
  const along = (axis: 0 | 2) => (near.position[axis] + near.back[axis] * back - far.position[axis] / zoom) / (1 - 1 / zoom);
  return { ...view, zoom, focus: { x: along(0), y: along(2) } };
}

/** The corners of something flat, like a photo. */
export function cornersOf({ width, height }: Size): XYZ[] {
  return [[0, 0, 0], [width, 0, 0], [0, 0, height], [width, 0, height]];
}

/** Everything on a floor that has to be on the screen. */
export function edgesOf({ outline, walls, hallways, exits, start }: Floor, wallHeight: number): XYZ[] {
  const places = [...outline, ...[...walls, ...hallways].flatMap(({ a, b }) => [a, b]), ...exits.map(({ at }) => at), ...(start ? [start] : [])];
  return places.flatMap(({ x, y }): XYZ[] => [[x, 0, y], [x, wallHeight, y]]);
}
